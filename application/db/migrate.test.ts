import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import type { Pool } from 'pg';
import { migrate, readMigrations } from '../api/src/migrate.js';
const migration = { version: 1, name: '001_test.sql', sql: 'CREATE TABLE example(id INT)', checksum: 'checksum' };
function fixture(applied: unknown[] = []) {
  const query = vi.fn(async (sql: string, _params?: unknown[]) => ({ rows: sql.startsWith('SELECT version') ? applied : [] }));
  const release = vi.fn();
  return { pool: { connect: async () => ({ query, release }) } as unknown as Pool, query, release };
}
describe('versioned migration runner', () => {
  it('locks a dedicated session and commits DDL and ledger together', async () => {
    const f = fixture(); await migrate(f.pool, [migration]);
    const calls = f.query.mock.calls.map(([sql]) => sql);
    expect(calls.indexOf('SELECT pg_advisory_lock(73010501)')).toBeLessThan(calls.indexOf('BEGIN'));
    expect(calls.indexOf('BEGIN')).toBeLessThan(calls.indexOf(migration.sql));
    expect(calls.findIndex(sql => sql.startsWith('INSERT INTO schema_migrations'))).toBeLessThan(calls.indexOf('COMMIT'));
    expect(calls).toContain('SELECT pg_advisory_unlock(73010501)'); expect(f.release).toHaveBeenCalledWith(false);
  });
  it('skips a matching applied version', async () => {
    const f = fixture([migration]); await migrate(f.pool, [migration]);
    expect(f.query).not.toHaveBeenCalledWith(migration.sql);
  });
  it.each([[{ ...migration, checksum: 'changed' }], [{ ...migration, name: '001_renamed.sql' }], [{ ...migration, version: 2 }]])('rejects missing or changed migration before DDL', async row => {
    const f = fixture([row]); await expect(migrate(f.pool, [migration])).rejects.toThrow('Migration drift');
    expect(f.query).not.toHaveBeenCalledWith('BEGIN'); expect(f.release).toHaveBeenCalled();
  });
  it('rolls back failed DDL and does not write a ledger entry', async () => {
    const f = fixture(); f.query.mockImplementation(async (sql: string) => { if (sql === migration.sql) throw new Error('bad DDL'); return { rows: [] }; });
    await expect(migrate(f.pool, [migration])).rejects.toThrow('bad DDL');
    expect(f.query).toHaveBeenCalledWith('ROLLBACK');
    expect(f.query.mock.calls.some(([sql]) => sql.startsWith('INSERT INTO schema_migrations'))).toBe(false);
  });
  it('destroys a connection if unlock fails', async () => {
    const f = fixture([migration]); f.query.mockImplementation(async (sql: string) => { if (sql.includes('pg_advisory_unlock')) throw new Error('gone'); return { rows: sql.startsWith('SELECT version') ? [migration] : [] }; });
    await migrate(f.pool, [migration]); expect(f.release).toHaveBeenCalledWith(true);
  });
  it('rejects duplicate numeric versions and hashes file bytes', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'nexus-migrations-'));
    try {
      await writeFile(join(directory, '001_one.sql'), 'SELECT 1;');
      const first = await readMigrations(directory); expect(first[0].checksum).toHaveLength(64);
      await writeFile(join(directory, '001_one.sql'), 'SELECT 2;');
      expect((await readMigrations(directory))[0].checksum).not.toBe(first[0].checksum);
      await writeFile(join(directory, '01_two.sql'), 'SELECT 2;');
      await expect(readMigrations(directory)).rejects.toThrow('Duplicate');
    } finally { await rm(directory, { recursive: true }); }
  });
});
