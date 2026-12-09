import { Queue, Worker } from 'bullmq';
import { Pool } from 'pg';
import { dispatch } from './dispatch.js';
import { processOrder } from './process-order.js';
import { readConfig } from './config.js';
import { correlation, withOrderSpan, type OrderPayload } from './telemetry.js';

async function main() {
  const config = readConfig();
  const pool = new Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  pool.on('error', () => console.error(JSON.stringify({ event: 'database_unavailable' })));
  const queue = new Queue('orders', { prefix: config.prefix,
    connection: { ...config.connection, enableOfflineQueue: false, maxRetriesPerRequest: 1 } });
  const worker = new Worker<OrderPayload>('orders', job =>
    withOrderSpan('order.process', job.data, async () => {
      await processOrder(pool, job.data.orderId, job.id);
      console.log(JSON.stringify({ event: 'order_processed', jobId: job.id, ...correlation(job.data) }));
    }), { prefix: config.prefix, connection: { ...config.connection, maxRetriesPerRequest: null },
      concurrency: config.concurrency, maxStalledCount: 1 });
  queue.on('error', () => console.error(JSON.stringify({ event: 'queue_unavailable' })));
  worker.on('error', () => console.error(JSON.stringify({ event: 'worker_unavailable' })));
  worker.on('failed', job => console.error(JSON.stringify({ event: 'order_job_failed', jobId: job?.id,
    attemptsMade: job?.attemptsMade, ...correlation(job?.data ?? {}) })));
  let stopping = false;
  let wake: (() => void) | undefined;
  const running = (async () => {
    while (!stopping) {
      try { await dispatch(pool, queue, config); }
      catch { console.error(JSON.stringify({ event: 'dispatch_failed' })); }
      if (!stopping) await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, config.pollMs);
        wake = () => { clearTimeout(timer); resolve(); };
      });
    }
  })();
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    wake?.();
    const deadline = setTimeout(() => {
      console.error(JSON.stringify({ event: 'shutdown_timeout' }));
      process.exit(1);
    }, 30000);
    deadline.unref();
    try {
      await running;
      await worker.close();
      await queue.close();
      await pool.end();
    } finally { clearTimeout(deadline); }
  }
  const stop = () => { void shutdown().catch(() => { process.exitCode = 1; }); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  console.log(JSON.stringify({ event: 'worker_started', queue: 'orders', prefix: config.prefix }));
}
main().catch(() => { console.error(JSON.stringify({ event: 'worker_start_failed' })); process.exitCode = 1; });
