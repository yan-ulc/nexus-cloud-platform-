import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

test('first launch imports credentials, keeps them ignored and persistent, and never logs them', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'nexus-local-test-'));
  try {
    mkdirSync(resolve(root, 'scripts'));
    copyFileSync(new URL('./local.mjs', import.meta.url), resolve(root, 'scripts/local.mjs'));
    writeFileSync(resolve(root, 'package.json'), '{}');
    const supplied = {
      DATABASE_URL: 'postgres://nexus:private-db-password@127.0.0.1:5432/nexus',
      AUTH_SECRET: 'private-auth-secret-12345678901234567890123456789',
      S3_ACCESS_KEY: 'private-access-key', S3_SECRET_KEY: 'private-storage-secret',
    };
    const launch = overrides => spawnSync(process.execPath, [resolve(root, 'scripts/local.mjs')], {
      env: { ...process.env, ...supplied, ...overrides }, encoding: 'utf8', timeout: 10000,
    });
    // No node_modules in this fixture: fail before contacting Docker or a DB.
    const first = launch({});
    assert.equal(first.status, 1);
    const configPath = resolve(root, '.local/runtime.json');
    const original = readFileSync(configPath, 'utf8');
    const config = JSON.parse(original);
    for (const [key, value] of Object.entries(supplied)) {
      assert.equal(config[key], value);
      assert.ok(!`${first.stdout}${first.stderr}`.includes(value));
    }
    assert.equal(config.S3_ENDPOINT, 'http://127.0.0.1:9000');
    assert.equal(readFileSync(resolve(root, '.local/.gitignore'), 'utf8'), '*\n');
    const second = launch({ AUTH_SECRET: 'replacement-must-not-be-used' });
    assert.equal(second.status, 1);
    assert.equal(readFileSync(configPath, 'utf8'), original);
    writeFileSync(configPath, '{invalid-sensitive-json');
    const broken = launch({});
    assert.equal(broken.status, 1);
    assert.ok(!`${broken.stdout}${broken.stderr}`.includes('invalid-sensitive-json'));
    assert.equal(readFileSync(configPath, 'utf8'), '{invalid-sensitive-json');
  } finally {
    // Only this test's mkdtemp directory is removed; never application data.
    rmSync(root, { recursive: true, force: true });
  }
});
