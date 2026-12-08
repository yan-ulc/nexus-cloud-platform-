import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { Pool } from 'pg';
const pool = new Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://nexus:nexus@localhost:5432/nexus' });
const here = dirname(fileURLToPath(import.meta.url));
const sql = await readFile(resolve(here, '../../db/migrations/001_initial.sql'), 'utf8');
await pool.query(sql); await pool.end(); console.log(JSON.stringify({ event: 'migration_applied', file: '001_initial.sql' }));
