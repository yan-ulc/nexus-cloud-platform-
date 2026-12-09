import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { Pool } from 'pg';

export type Migration = { version: number; name: string; sql: string; checksum: string };
const here = dirname(fileURLToPath(import.meta.url));
export async function readMigrations(directory = resolve(here, '../../db/migrations')): Promise<Migration[]> {
  const names = (await readdir(directory)).filter(name => name.endsWith('.sql'));
  const migrations = await Promise.all(names.map(async name => {
    const match = /^(\d+)_[-a-zA-Z0-9_]+\.sql$/.exec(name);
    if (!match || !Number.isSafeInteger(Number(match[1])) || Number(match[1]) < 1) throw new Error(`Invalid migration name: ${name}`);
    const sql = await readFile(resolve(directory, name), 'utf8');
    return { version: Number(match[1]), name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
  }));
  migrations.sort((a, b) => a.version - b.version);
  if (new Set(migrations.map(m => m.version)).size !== migrations.length) throw new Error('Duplicate migration version');
  return migrations;
}

export async function migrate(pool: Pool, migrations: Migration[]) {
  const client = await pool.connect();
  let locked = false;
  let broken = false;
  try {
    await client.query("SET lock_timeout = '30s'");
    await client.query('SELECT pg_advisory_lock(73010501)');
    locked = true;
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version BIGINT PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    const applied = (await client.query('SELECT version,name,checksum FROM schema_migrations ORDER BY version')).rows;
    for (const row of applied) {
      const source = migrations.find(m => m.version === Number(row.version));
      if (!source || source.name !== row.name || source.checksum !== row.checksum) throw new Error(`Migration drift at version ${row.version}`);
    }
    const versions = new Set(applied.map(row => Number(row.version)));
    const latest = Math.max(0, ...versions);
    if (migrations.some(m => !versions.has(m.version) && m.version < latest)) throw new Error('Out-of-order migration');
    for (const migration of migrations) {
      if (versions.has(migration.version)) continue;
      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        await client.query('INSERT INTO schema_migrations(version,name,checksum) VALUES ($1,$2,$3)',
          [migration.version, migration.name, migration.checksum]);
        await client.query('COMMIT');
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { broken = true; }
        throw error;
      }
    }
  } finally {
    try {
      if (locked) await client.query('SELECT pg_advisory_unlock(73010501)');
      await client.query('RESET lock_timeout');
    } catch { broken = true; }
    client.release(broken);
  }
}

export async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !/^postgres(?:ql)?:\/\//.test(databaseUrl)) throw new Error('DATABASE_URL must be a PostgreSQL URL');
  const pool = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
  try {
    await migrate(pool, await readMigrations());
    console.log(JSON.stringify({ event: 'migrations_complete' }));
  } finally { await pool.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => { console.error(JSON.stringify({ event: 'migration_failed' })); process.exitCode = 1; });
}
