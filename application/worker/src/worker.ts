import { Worker } from 'bullmq';
import { Pool } from 'pg';
const pool = new Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://nexus:nexus@localhost:5432/nexus' });
const worker = new Worker('orders', async (job) => { await pool.query("UPDATE orders SET status='processing' WHERE id=$1", [job.data.orderId]); await pool.query("UPDATE orders SET status='completed' WHERE id=$1", [job.data.orderId]); console.log(JSON.stringify({ event: 'order_job_processed', jobId: job.id, orderId: job.data.orderId })); }, { connection: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' } });
worker.on('failed', (job, error) => console.error(JSON.stringify({ event: 'order_job_failed', jobId: job?.id, error: error.message })));
console.log(JSON.stringify({ event: 'worker_started', queue: 'orders' }));
