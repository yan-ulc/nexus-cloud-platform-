import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { describe, it, expect } from 'vitest';
import { Pool } from 'pg';
import { Queue, Worker } from 'bullmq';
import { migrate, readMigrations } from '../api/src/migrate.js';
import { dispatch } from '../worker/src/dispatch.js';
import { processOrder } from '../worker/src/process-order.js';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
const redisUrl = process.env.INTEGRATION_REDIS_URL;
describe.skipIf(!databaseUrl || !redisUrl)('isolated PostgreSQL / BullMQ integration', () => {
  it('proves migrations, rollback, repeatable seed, duplicate delivery and restart failure recovery', async () => {
    const schema = 'phase01_' + randomUUID().replaceAll('-', '');
    const admin = new Pool({ connectionString: databaseUrl });
    const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}` });
    const redis = new URL(redisUrl!);
    const connection = { host: redis.hostname, port: Number(redis.port || 6379), maxRetriesPerRequest: null };
    const prefix = schema;
    const queue = new Queue('orders', { connection, prefix });
    let worker: Worker | undefined;
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      const migrations = await readMigrations();
      await Promise.all([migrate(pool, migrations), migrate(pool, migrations)]);
      expect(Number((await pool.query('SELECT COUNT(*) FROM schema_migrations')).rows[0].count)).toBe(migrations.length);
      expect(Number((await pool.query('SELECT COUNT(*) FROM products')).rows[0].count)).toBe(0);
      const broken = { version: 999, name: '999_broken.sql', checksum: 'synthetic', sql: 'CREATE TABLE rollback_probe(id INT); SELECT missing_column FROM rollback_probe;' };
      await expect(migrate(pool, [...migrations, broken])).rejects.toThrow();
      expect((await pool.query("SELECT to_regclass($1) AS relation", [`${schema}.rollback_probe`])).rows[0].relation).toBeNull();
      expect(Number((await pool.query('SELECT COUNT(*) FROM schema_migrations WHERE version=999')).rows[0].count)).toBe(0);
      await expect(migrate(pool, migrations.map((m, i) => i === 0 ? { ...m, checksum: 'changed' } : m))).rejects.toThrow('Migration drift');
      const seed = await readFile(new URL('./seed.sql', import.meta.url), 'utf8');
      await pool.query(seed); await pool.query("UPDATE products SET stock=2 WHERE sku='NEX-001'"); await pool.query(seed);
      expect(Number((await pool.query('SELECT COUNT(*) FROM products')).rows[0].count)).toBe(3);
      expect((await pool.query("SELECT stock FROM products WHERE sku='NEX-001'")).rows[0].stock).toBe(2);
      const userId = (await pool.query("INSERT INTO users(email,password_hash,role) VALUES ('synthetic@example.invalid','disabled','customer') RETURNING id")).rows[0].id;
      async function createEvent() {
        const id = (await pool.query('INSERT INTO orders(user_id,total_minor,idempotency_key) VALUES ($1,0,$2) RETURNING id', [userId, randomUUID()])).rows[0].id;
        const payload = { orderId: id, requestId: 'integration-request', traceparent: '00-12345678901234567890123456789012-1234567890123456-01' };
        const eventId = (await pool.query("INSERT INTO outbox(event_type,payload) VALUES ('order.created',$1) RETURNING id", [payload])).rows[0].id;
        return { id, eventId, payload };
      }
      const success = await createEvent();
      await dispatch(pool, queue);
      expect((await queue.getJob(success.eventId))?.data).toEqual(success.payload);
      // Simulate dispatcher crash after enqueue, before acknowledgement commit.
      await pool.query("UPDATE outbox SET status='pending',next_attempt_at=NOW() WHERE id=$1", [success.eventId]);
      await dispatch(pool, queue);
      expect(await queue.getWaitingCount()).toBe(1);
      await Promise.all([processOrder(pool, success.id, success.eventId), processOrder(pool, success.id, success.eventId)]);
      expect((await pool.query('SELECT status FROM orders WHERE id=$1', [success.id])).rows[0].status).toBe('completed');
      await (await queue.getJob(success.eventId))!.remove();
      const failure = await createEvent();
      await dispatch(pool, queue, { jobAttempts: 2 });
      let calls = 0;
      worker = new Worker('orders', async () => { calls++; throw new Error('synthetic failure'); }, { connection, prefix });
      const deadline = Date.now() + 15000;
      while (await (await queue.getJob(failure.eventId))!.getState() !== 'failed') {
        if (Date.now() > deadline) throw new Error('Retry exhaustion timed out');
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      expect(calls).toBe(2);
      await worker.close(); worker = undefined;
      // A fresh dispatcher recovers terminal state without relying on process-local failed events.
      await pool.query('UPDATE outbox SET next_attempt_at=NOW() WHERE id=$1', [failure.eventId]);
      const restarted = new Queue('orders', { connection, prefix });
      try { await dispatch(pool, restarted); } finally { await restarted.close(); }
      expect((await pool.query('SELECT status,last_error FROM outbox WHERE id=$1', [failure.eventId])).rows[0]).toEqual({ status: 'failed', last_error: 'job_exhausted' });
      await processOrder(pool, failure.id, failure.eventId);
      expect((await pool.query('SELECT status FROM orders WHERE id=$1', [failure.id])).rows[0].status).toBe('failed');
      const recovered = await createEvent();
      await dispatch(pool, queue);
      await (await queue.getJob(recovered.eventId))!.remove();
      await pool.query('UPDATE outbox SET next_attempt_at=NOW() WHERE id=$1', [recovered.eventId]);
      await dispatch(pool, queue);
      expect((await pool.query('SELECT attempts FROM outbox WHERE id=$1', [recovered.eventId])).rows[0].attempts).toBe(2);
      worker = new Worker('orders', job => processOrder(pool, job.data.orderId, job.id), { connection, prefix });
      const recoveryDeadline = Date.now() + 10000;
      while ((await pool.query('SELECT status FROM outbox WHERE id=$1', [recovered.eventId])).rows[0].status !== 'completed') {
        if (Date.now() > recoveryDeadline) throw new Error('Restart recovery timed out');
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      expect((await pool.query('SELECT status FROM orders WHERE id=$1', [recovered.id])).rows[0].status).toBe('completed');
    } finally {
      await worker?.close();
      await queue.obliterate({ force: true }); await queue.close();
      await pool.end();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.end();
    }
  }, 30000);
});
