import type { Pool } from 'pg';

export async function processOrder(pool: Pool, orderId: string, eventId?: string) {
  if (typeof orderId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(orderId)) throw new Error('Invalid order id');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Lock outbox before order, matching dispatcher lock order to avoid deadlocks.
    if (eventId) await client.query('SELECT id FROM outbox WHERE id=$1 FOR UPDATE', [eventId]);
    const order = await client.query('SELECT status FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
    if (!order.rowCount) throw new Error('Order does not exist');
    if (['pending', 'processing'].includes(order.rows[0].status)) {
      await client.query("UPDATE orders SET status='completed' WHERE id=$1 AND status IN ('pending','processing')", [orderId]);
    }
    if (eventId) await client.query("UPDATE outbox SET status=$2,last_error=NULL WHERE id=$1 AND status <> 'failed'",
      [eventId, order.rows[0].status === 'failed' ? 'failed' : 'completed']);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
