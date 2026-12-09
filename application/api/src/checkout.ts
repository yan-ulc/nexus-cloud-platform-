import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { ApiError } from './errors.js';
export type CartItem = { product_id: string; quantity: number };
export async function checkout(pool: Pool, userId: string, key: string, items: CartItem[], traceparent?: string) {
  const sorted = [...items].sort((a,b) => BigInt(a.product_id) < BigInt(b.product_id) ? -1 : 1);
  const hash = createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '10s'");
    // Serialize the user/key BEFORE reading: a waiting transaction sees the committed order.
    // Hash collisions only serialize unrelated requests; uniqueness remains enforced by PostgreSQL.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [userId + ':' + key]);
    const existing = await client.query('SELECT * FROM orders WHERE user_id=$1 AND idempotency_key=$2', [userId,key]);
    if (existing.rowCount) {
      if (existing.rows[0].request_hash !== hash) throw new ApiError(409,'IDEMPOTENCY_CONFLICT','Idempotency key was used with a different request');
      await client.query('COMMIT');
      const { request_hash, ...order } = existing.rows[0];
      return { data: order, idempotent: true };
    }
    const products = await client.query('SELECT id,price_minor,stock FROM products WHERE id=ANY($1::bigint[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE', [sorted.map(i=>i.product_id)]);
    if (products.rowCount !== sorted.length) throw new ApiError(422,'PRODUCT_NOT_FOUND','One or more products do not exist');
    const byId = new Map(products.rows.map(p=>[p.id,p]));
    let total = 0;
    for (const item of sorted) {
      const p = byId.get(item.product_id)!;
      if (p.stock < item.quantity) throw new ApiError(422,'INSUFFICIENT_STOCK','Insufficient stock');
      total += p.price_minor * item.quantity;
      if (!Number.isSafeInteger(total) || total > 2147483647) throw new ApiError(422,'ORDER_TOO_LARGE','Order total exceeds supported amount');
    }
    const result = await client.query('INSERT INTO orders(user_id,total_minor,idempotency_key,request_hash) VALUES($1,$2,$3,$4) RETURNING *',[userId,total,key,hash]);
    const { request_hash, ...order } = result.rows[0];
    for (const item of sorted) {
      await client.query('INSERT INTO order_items(order_id,product_id,quantity,unit_price_minor) VALUES($1,$2,$3,$4)',[order.id,item.product_id,item.quantity,byId.get(item.product_id)!.price_minor]);
      await client.query('UPDATE products SET stock=stock-$1 WHERE id=$2',[item.quantity,item.product_id]);
    }
    await client.query('INSERT INTO outbox(event_type,payload) VALUES($1,$2)',['order.created',JSON.stringify({orderId:order.id,...(traceparent ? {traceparent} : {})})]);
    await client.query('COMMIT');
    return {data:order,idempotent:false};
  } catch (error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally { client.release(); }
}
