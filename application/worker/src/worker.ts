import { Worker } from 'bullmq';
const worker = new Worker('orders', async (job) => { console.log(JSON.stringify({ event: 'order_job_processed', jobId: job.id, orderId: job.data.orderId })); }, { connection: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' } });
worker.on('failed', (job, error) => console.error(JSON.stringify({ event: 'order_job_failed', jobId: job?.id, error: error.message })));
console.log(JSON.stringify({ event: 'worker_started', queue: 'orders' }));
