#!/usr/bin/env node
// Clean checkout: npm ci && node scripts/local.mjs (or npm run dev).
// Parent integration: compose must use POSTGRES_* and MINIO_ROOT_* below,
// expose 5432/6379/9002, and provide dependency healthchecks.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StringDecoder } from 'node:string_decoder';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const local = resolve(root, '.local');
const runtime = resolve(local, 'runtime.json');
const children = new Set();
let stopping = false;
let secrets = [];

function redact(value) {
  let result = String(value);
  for (const secret of secrets) result = result.split(secret).join('[REDACTED]');
  return result.replace(/\b(?:postgres(?:ql)?|redis|rediss):\/\/[^\s"']+/gi, '[REDACTED_URL]');
}

function log(label, value) {
  process.stdout.write(`[${label}] ${redact(value)}\n`);
}

function output(stream, label) {
  const decoder = new StringDecoder('utf8');
  let pending = '';
  let discarding = false;
  stream.on('data', chunk => {
    let decoded = decoder.write(chunk);
    if (discarding) {
      const end = decoded.indexOf('\n');
      if (end === -1) return;
      decoded = decoded.slice(end + 1);
      discarding = false;
    }
    pending += decoded;
    let end;
    while ((end = pending.indexOf('\n')) !== -1) {
      log(label, pending.slice(0, end).replace(/\r$/, ''));
      pending = pending.slice(end + 1);
    }
    // Never emit partial lines: a secret can span arbitrary chunks.
    if (pending.length > 1024 * 1024) {
      pending = '';
      discarding = true;
      log(label, '[oversized log line suppressed]');
    }
  });
  stream.on('end', () => {
    pending += decoder.end();
    if (pending && !discarding) log(label, pending);
  });
}

function start(command, args, label, env) {
  const child = spawn(command, args, {
    cwd: root, env, windowsHide: true, detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.add(child);
  output(child.stdout, label);
  output(child.stderr, label);
  const done = new Promise((resolveDone, reject) => {
    child.once('error', () => reject(new Error(`${label}: unable to start; check installation`)));
    child.once('close', (code, signal) => {
      children.delete(child);
      if (code === 0) resolveDone();
      else reject(new Error(`${label}: exited (${signal ?? code})`));
    });
  });
  return { child, done };
}

async function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  await Promise.all([...children].map(child => new Promise(resolveStop => {
    if (!child.pid) return resolveStop();
    if (process.platform === 'win32') {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true, stdio: 'ignore',
      });
      killer.once('error', resolveStop);
      killer.once('close', resolveStop);
    } else {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { return resolveStop(); }
      const timer = setTimeout(() => {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already exited */ }
        resolveStop();
      }, 4000);
      child.once('close', () => { clearTimeout(timer); resolveStop(); });
    }
  })));
  log('local', 'Application processes stopped; dependency containers and volumes retained.');
}

function config() {
  mkdirSync(local, { recursive: true, mode: 0o700 });
  // Ignore before writing any secrets, including on a fresh checkout.
  const ignore = resolve(local, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n', { flag: 'wx', mode: 0o600 });
  if (!readFileSync(ignore, 'utf8').split(/\r?\n/).includes('*')) {
    throw new Error('.local/.gitignore must ignore all runtime files with *');
  }
  if (!existsSync(runtime)) {
    const secret = () => randomBytes(32).toString('hex');
    let legacyVolume = false;
    if (!process.env.DATABASE_URL && !process.env.POSTGRES_PASSWORD) {
      const volumes = spawnSync('docker', ['volume', 'ls', '--format', '{{.Name}}'], {
        encoding: 'utf8', windowsHide: true, timeout: 15000,
      });
      if (volumes.error || volumes.status !== 0) throw new Error('Cannot inspect Docker volumes; start Docker before first launch. No runtime credentials were written.');
      legacyVolume = volumes.stdout.split(/\r?\n/).includes('application_postgres_data');
    }
    const postgresPassword = process.env.POSTGRES_PASSWORD || (legacyVolume ? 'nexus' : secret());
    const postgresUser = process.env.POSTGRES_USER || 'nexus';
    const postgresDb = process.env.POSTGRES_DB || 'nexus';
    const values = {
      DATABASE_URL: process.env.DATABASE_URL || `postgres://${encodeURIComponent(postgresUser)}:${encodeURIComponent(postgresPassword)}@127.0.0.1:5432/${encodeURIComponent(postgresDb)}`,
      REDIS_URL: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
      AUTH_SECRET: process.env.AUTH_SECRET || secret(),
      S3_ENDPOINT: process.env.S3_ENDPOINT || 'http://127.0.0.1:9002',
      S3_BUCKET: process.env.S3_BUCKET || 'nexus-local',
      S3_ACCESS_KEY: process.env.S3_ACCESS_KEY || process.env.MINIO_ROOT_USER || `nexus${randomBytes(8).toString('hex')}`,
      S3_SECRET_KEY: process.env.S3_SECRET_KEY || process.env.MINIO_ROOT_PASSWORD || secret(),
    };
    writeFileSync(runtime, JSON.stringify(values, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  }
  let values;
  try { values = JSON.parse(readFileSync(runtime, 'utf8')); }
  catch { throw new Error('Cannot parse .local/runtime.json; existing file was preserved'); }
  for (const key of ['DATABASE_URL', 'REDIS_URL', 'AUTH_SECRET', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY']) {
    if (typeof values?.[key] !== 'string' || !values[key]) throw new Error(`Missing runtime field: ${key}`);
  }
  let db;
  try {
    db = new URL(values.DATABASE_URL);
    if (!['postgres:', 'postgresql:'].includes(db.protocol)) throw new Error();
    values.POSTGRES_USER = decodeURIComponent(db.username);
    values.POSTGRES_PASSWORD = decodeURIComponent(db.password);
    values.POSTGRES_DB = decodeURIComponent(db.pathname.slice(1));
  } catch { throw new Error('Invalid DATABASE_URL in runtime config'); }
  values.MINIO_ROOT_USER = values.S3_ACCESS_KEY;
  values.MINIO_ROOT_PASSWORD = values.S3_SECRET_KEY;
  secrets = [...new Set([
    ...Object.entries(process.env).filter(([key]) => /SECRET|PASSWORD|TOKEN|ACCESS_KEY|DATABASE_URL|REDIS_URL/i.test(key)).map(([, value]) => value),
    values.AUTH_SECRET, values.S3_ACCESS_KEY, values.S3_SECRET_KEY,
    values.DATABASE_URL, values.REDIS_URL, values.POSTGRES_PASSWORD,
  ].filter(Boolean).flatMap(value => [value, encodeURIComponent(value)]))].sort((a, b) => b.length - a.length);
  return { ...process.env, ...values, APP_ENV: 'local', PORT: '8081', VITE_API_URL: 'http://localhost:8081' };
}

async function main() {
  if (process.argv.includes('--help')) {
    console.log('Usage: node scripts/local.mjs [--help]\nRun npm ci first. Requires Docker Compose v2 with --wait.\nFirst launch imports credentials from the process environment; later launches reuse .local/runtime.json.\nExisting application_postgres_data retains legacy nexus/nexus defaults; other existing databases require DATABASE_URL.\nExisting MinIO requires its original S3 credentials. No credentials or volumes are reset.\nAPI: http://localhost:8081; frontend: http://localhost:5173. Ctrl+C stops application children only.');
    return;
  }
  const env = config();
  const bundledNode = resolve(root, 'node_modules/node/bin/node.exe');
  const node = process.platform === 'win32' && existsSync(bundledNode) ? bundledNode : process.execPath;
  const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH';
  env[pathKey] = `${dirname(node)}${delimiter}${env[pathKey] || ''}`;
  env.npm_node_execpath = node;
  const require = createRequire(resolve(root, 'package.json'));
  let npm;
  // npm_execpath is available under npm run dev; direct launch resolves npm
  // alongside node without invoking a Windows shell with secret-bearing text.
  const candidates = [process.env.npm_execpath, resolve(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), resolve(dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js')];
  npm = candidates.find(path => path && existsSync(path));
  if (!npm) throw new Error('Cannot locate npm CLI; launch through npm run dev');
  try { require.resolve('tsx'); require.resolve('vite'); }
  catch { throw new Error('Dependencies missing; run npm ci before launching'); }
  const runNpm = (args, label) => start(node, [npm, ...args], label, env);
  // Empty env file prevents Compose implicitly loading an unrelated .env.
  const composeEnv = resolve(local, 'compose.env');
  if (!existsSync(composeEnv)) writeFileSync(composeEnv, '', { flag: 'wx', mode: 0o600 });
  log('local', 'Starting dependencies; runtime credentials are stored in ignored .local/runtime.json.');
  await start('docker', ['compose', '--env-file', composeEnv, '-f', resolve(root, 'application/compose.yaml'), 'up', '-d', '--wait', '--wait-timeout', '120'], 'compose', env).done;
  if (stopping) return;
  await runNpm(['--workspace', 'application/api', 'run', 'migrate'], 'migrate').done;
  if (stopping) return;
  await start(node, [require.resolve('tsx/cli'), resolve(root, 'application/api/src/init-storage.ts')], 'storage-init', env).done;
  if (stopping) return;
  const apiPackage = JSON.parse(readFileSync(resolve(root, 'application/api/package.json'), 'utf8'));
  if (apiPackage.scripts?.seed) await runNpm(['--workspace', 'application/api', 'run', 'seed'], 'seed').done;
  else if (existsSync(resolve(root, 'application/db/seed.ts'))) {
    await start(node, [require.resolve('tsx/cli'), resolve(root, 'application/db/seed.ts')], 'seed', env).done;
  } else throw new Error('Seed entry point missing: provide API seed script or application/db/seed.ts');
  if (stopping) return;
  const services = [
    runNpm(['--workspace', 'application/api', 'run', 'dev'], 'api'),
    runNpm(['--workspace', 'application/worker', 'run', 'dev'], 'worker'),
    runNpm(['--workspace', 'application/frontend', 'run', 'dev', '--', '--port', '5173', '--strictPort'], 'frontend'),
  ];
  log('local', 'Launching API on http://localhost:8081 and frontend on http://localhost:5173.');
  await Promise.race(services.map(({ done }) => done));
  if (!stopping) throw new Error('An application process stopped unexpectedly');
}

process.on('SIGINT', () => { void stop(130); });
process.on('SIGTERM', () => { void stop(143); });
main().catch(async error => {
  if (!stopping) { log('local', error.message); await stop(1); }
});
