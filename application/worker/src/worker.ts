import { Queue, Worker } from 'bullmq';
import { Pool } from 'pg';
import { dispatch } from './dispatch.js';
import { processOrder } from './process-order.js';
const pool = new Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://nexus:nexus@localhost:5432/nexus' });
const redis = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
const connection = { host: redis.hostname, port: Number(redis.port || 6379),
  username: redis.username || undefined, password: redis.password || undefined,
  db: Number(redis.pathname.slice(1) || 0), ...(redis.protocol === 'rediss:' ? { tls: {} } : {}) };
const queue = new Queue('orders', { connection: { ...connection, enableOfflineQueue: false, maxRetriesPerRequest: 1 } });
const worker = new Worker('orders', async (job) => {
  await processOrder(pool, job.data.orderId);
}, { connection });
queue.on('error', () => console.error(JSON.stringify({ event: 'queue_unavailable' })));
worker.on('error', () => console.error(JSON.stringify({ event: 'worker_unavailable' })));
let stopping = false;
async function dispatchLoop() {
  while (!stopping) {
    try { await dispatch(pool, queue); }
    catch { console.error(JSON.stringify({ event: 'dispatch_failed' })); }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}
const running = dispatchLoop();
async function shutdown() {
  stopping = true;
  await running;
  await worker.close();
  await queue.close();
  await pool.end();
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
worker.on('failed', (job, error) => console.error(JSON.stringify({ event: 'order_job_failed', jobId: job?.id, error: error.message })));
console.log(JSON.stringify({ event: 'worker_started', queue: 'orders' }));
