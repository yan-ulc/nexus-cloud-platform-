import { Pool } from 'pg';
import { bootstrapAdmin } from './bootstrap-admin.js';

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3000 });
  try {
    await bootstrapAdmin(pool, process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
    console.log('Admin created');
  } finally { await pool.end(); }
}
main().catch(() => {
  // Do not emit driver errors containing query parameters or credentials.
  console.error('Admin creation failed. Check configuration and whether the account already exists.');
  process.exitCode = 1;
});
