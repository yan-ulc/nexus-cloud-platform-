import type { Pool, PoolClient } from 'pg';
import type { Queue } from 'bullmq';
import { withOrderSpan } from './telemetry.js';

export type DispatchOptions = { jobAttempts?: number; publishAttempts?: number };
async function fail(client: PoolClient, id: string, orderId: unknown, reason: string) {
  await client.query("UPDATE outbox SET status='failed',last_error=$2 WHERE id=$1", [id, reason]);
  // Compare as text so malformed payloads still reach the dead-letter state.
  await client.query("UPDATE orders SET status='failed' WHERE id::text=$1 AND status IN ('pending','processing')", [typeof orderId === 'string' ? orderId : null]);
}
export async function dispatch(pool: Pool, queue: Queue, options: DispatchOptions = {}) {
  const { jobAttempts = 3, publishAttempts = 5 } = options;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`SELECT id,event_type,payload,status,attempts FROM outbox
      WHERE status IN ('pending','published') AND next_attempt_at <= NOW()
      ORDER BY next_attempt_at,created_at LIMIT 20 FOR UPDATE SKIP LOCKED`);
    for (const event of result.rows) {
      const payload = event.payload ?? {};
      if (event.event_type !== 'order.created' || typeof payload.orderId !== 'string') {
        await fail(client, event.id, payload.orderId, 'invalid_event');
        continue;
      }
      // Durable truth wins even if queue data disappeared or an acknowledgement was lost.
      const order = await client.query('SELECT status FROM orders WHERE id::text=$1', [payload.orderId]);
      if (!order.rowCount || ['completed', 'failed'].includes(order.rows[0].status)) {
        if (!order.rowCount) await fail(client, event.id, payload.orderId, 'order_missing');
        else await client.query('UPDATE outbox SET status=$2 WHERE id=$1', [event.id, order.rows[0].status]);
        continue;
      }
      let job;
      try { job = await queue.getJob(event.id); }
      catch { await defer(client, event.id); continue; }
      if (job) {
        let state;
        try { state = await job.getState(); }
        catch { await defer(client, event.id); continue; }
        if (state === 'failed') {
          await fail(client, event.id, payload.orderId, 'job_exhausted');
        } else if (state === 'completed') {
          // A completed queue job without committed domain state is inconsistent.
          await fail(client, event.id, payload.orderId, 'job_state_mismatch');
        } else {
          await client.query("UPDATE outbox SET status='published',next_attempt_at=NOW()+INTERVAL '5 seconds' WHERE id=$1", [event.id]);
        }
        continue;
      }
      if (event.attempts >= publishAttempts) {
        await fail(client, event.id, payload.orderId, 'publication_exhausted');
        continue;
      }
      let published = false;
      try {
        await withOrderSpan('order.publish', payload, () => queue.add('order.created', payload, {
          jobId: event.id, attempts: jobAttempts,
          backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: false, removeOnFail: false,
        }));
        published = true;
      } catch { /* Persist the attempt and a sanitized reason below. */ }
      const attempts = event.attempts + 1;
      await client.query(`UPDATE outbox SET status=$2,attempts=attempts+1,last_error=$3,
        next_attempt_at=NOW()+($4 * INTERVAL '1 millisecond') WHERE id=$1`,
        [event.id, published ? 'published' : 'pending', published ? null : 'queue_unavailable', Math.min(60000, 1000 * 2 ** (attempts - 1))]);
      if (!published && attempts >= publishAttempts) await fail(client, event.id, payload.orderId, 'publication_exhausted');
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
async function defer(client: PoolClient, id: string) {
  // A status lookup outage is not a failed publish; do not exhaust a possibly active job.
  await client.query("UPDATE outbox SET next_attempt_at=NOW()+INTERVAL '5 seconds',last_error='queue_unavailable' WHERE id=$1", [id]);
}
