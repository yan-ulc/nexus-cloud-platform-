import type { Pool } from 'pg';

export async function processOrder(pool: Pool, orderId: string) {
  // This simulated operation is atomic: duplicate delivery cannot regress status.
  await pool.query(
    "UPDATE orders SET status='completed' WHERE id=$1 AND status IN ('pending','processing')",
    [orderId],
  );
}
