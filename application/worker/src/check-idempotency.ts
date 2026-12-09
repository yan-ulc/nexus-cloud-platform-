import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { processOrder } from './process-order.js';

// A rolled-back synthetic transaction leaves no test records behind.
const pool = new Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://nexus:nexus@localhost:5432/nexus' });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const user = await client.query("INSERT INTO users(email,password_hash,role) VALUES ($1,'disabled','customer') RETURNING id", [crypto.randomUUID() + '@example.invalid']);
  const order = await client.query("INSERT INTO orders(user_id,total_minor,idempotency_key) VALUES ($1,0,$2) RETURNING id", [user.rows[0].id, crypto.randomUUID()]);
  const id = order.rows[0].id;
  const transaction = { connect: async () => ({ query: (sql: string, values?: unknown[]) => client.query(sql === 'BEGIN' ? 'SAVEPOINT process_order' : sql === 'COMMIT' ? 'RELEASE SAVEPOINT process_order' : sql === 'ROLLBACK' ? 'ROLLBACK TO SAVEPOINT process_order' : sql, values), release: () => {} }) } as unknown as Pool;
  await processOrder(transaction, id);
  await processOrder(transaction, id);
  assert.equal((await client.query('SELECT status FROM orders WHERE id=$1', [id])).rows[0].status, 'completed');
  await client.query("UPDATE orders SET status='failed' WHERE id=$1", [id]);
  await processOrder(transaction, id);
  assert.equal((await client.query('SELECT status FROM orders WHERE id=$1', [id])).rows[0].status, 'failed');
  console.log('PASS: duplicate delivery and terminal failed status');
} finally {
  await client.query('ROLLBACK');
  client.release();
  await pool.end();
}
