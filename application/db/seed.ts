import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Pool } from 'pg';
async function main() {
  if (!process.env.DATABASE_URL || !/^postgres(?:ql)?:\/\//.test(process.env.DATABASE_URL)) throw new Error('DATABASE_URL is required');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(await readFile(new URL('./seed.sql', pathToFileURL(resolve(process.argv[1]))), 'utf8'));
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    console.log(JSON.stringify({ event: 'synthetic_seed_complete' }));
  } finally { await pool.end(); }
}
main().catch(() => { console.error(JSON.stringify({ event: 'synthetic_seed_failed' })); process.exitCode = 1; });
