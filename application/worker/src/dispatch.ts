import type { Pool } from 'pg';
import type { Queue } from 'bullmq';

// Lock a bounded batch so multiple dispatchers cannot publish it concurrently.
// A crash after enqueue but before commit can redeliver; consumers must be idempotent.
export async function dispatch(pool: Pool, queue: Queue) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      "SELECT id,payload FROM outbox WHERE status='pending' ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED"
    );
    for (const event of result.rows) {
      try {
        await queue.add('order.created', event.payload, {
          jobId: event.id, attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
        });
      } catch {
        await client.query('UPDATE outbox SET attempts=attempts+1 WHERE id=$1', [event.id]);
        continue;
      }
      await client.query("UPDATE outbox SET status='published',attempts=attempts+1 WHERE id=$1", [event.id]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
