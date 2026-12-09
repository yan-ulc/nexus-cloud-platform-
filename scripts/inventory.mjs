#!/usr/bin/env node
// Offline metadata inventory. Never loads .env, .local, npm config or process env.
import { existsSync, readdirSync, readFileSync, lstatSync } from 'node:fs';
import { dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rel = path => relative(root, path).split(sep).join('/');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const warnings = [];
const packages = [];
const manifests = ['', 'application/api', 'application/worker', 'application/frontend'];
const direct = new Map();
for (const workspace of manifests) {
  const manifest = json(resolve(root, workspace, 'package.json'));
  for (const kind of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    for (const name of Object.keys(manifest[kind] ?? {})) {
      let base = resolve(root, workspace);
      let found;
      while (true) {
        const candidate = resolve(base, 'node_modules', name, 'package.json');
        if (existsSync(candidate)) { found = rel(dirname(candidate)); break; }
        if (base === root) break;
        base = dirname(base);
      }
      if (!found) warnings.push(`Missing direct dependency: ${workspace || '.'}: ${name}`);
      else direct.set(found, [...(direct.get(found) ?? []), { workspace: workspace || '.', kind }]);
    }
  }
}
function scan(directory) {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const path = resolve(directory, entry.name);
    if (entry.isSymbolicLink()) {
      warnings.push(`Skipped package link (workspaces scanned separately): ${rel(path)}`);
      continue;
    }
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('@')) { scan(path); continue; }
    const manifestPath = resolve(path, 'package.json');
    if (existsSync(manifestPath) && !lstatSync(manifestPath).isSymbolicLink()) {
      const manifest = json(manifestPath);
      const license = typeof manifest.license === 'string' ? manifest.license
        : manifest.license?.type ?? (Array.isArray(manifest.licenses)
          ? manifest.licenses.map(item => item.type).filter(Boolean).join(' OR ') : null);
      packages.push({ name: manifest.name ?? entry.name, version: manifest.version ?? 'UNKNOWN',
        license: license || 'UNKNOWN', path: rel(path),
        relationship: direct.has(rel(path)) ? 'direct' : 'transitive-or-extraneous',
        declaredBy: direct.get(rel(path)) ?? [] });
    }
    scan(resolve(path, 'node_modules'));
  }
}
for (const workspace of manifests) scan(resolve(root, workspace, 'node_modules'));
packages.sort((a, b) => a.path.localeCompare(b.path));
// Only public Compose declarations are read, never interpolated or executed.
const compose = readFileSync(resolve(root, 'application/compose.yaml'), 'utf8');
const services = [];
let service;
for (const line of compose.split(/\r?\n/)) {
  const name = /^  ([\w-]+):\s*$/.exec(line);
  if (name) { service = { name: name[1], image: null, publishedPorts: [] }; services.push(service); }
  const image = /^    image:\s*(\S+)/.exec(line);
  if (image && service) service.image = image[1];
  if (/^    ports:/.test(line) && service) service.publishedPorts = [...line.matchAll(/"([\d.:]+)"/g)].map(match => match[1]);
}
const report = {
  generatedAt: new Date().toISOString(), nodeRunningInventory: process.version,
  scope: 'Installed npm metadata, including dev and nested dependencies; not a vulnerability scan or license compliance determination.',
  limitations: ['Non-direct installed packages may be transitive or extraneous; no reachability claim.',
    'Symlinks are skipped; known workspace node_modules are scanned separately.',
    'Ports are declared configuration, not observed listeners; launcher ports below require review after launcher edits.',
    'Container digests are declarations, not verified running versions; container licenses require separate review.'],
  ports: { source: 'scripts/local.mjs (launcher defaults)', frontend: 5173, api: 8081, worker: null,
    compose: services.filter(item => item.image) },
  summary: { installedPackages: packages.length, direct: packages.filter(item => item.relationship === 'direct').length,
    unknownLicenses: packages.filter(item => item.license === 'UNKNOWN').length },
  warnings, packages,
};
process.stdout.write(JSON.stringify(report, null, 2) + '\n');
if (!packages.length || warnings.some(item => item.startsWith('Missing direct dependency:'))) process.exitCode = 1;
