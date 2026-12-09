import { describe, it, expect, vi } from 'vitest';
import type { Pool } from 'pg';
import type { Queue } from 'bullmq';
import { dispatch } from './dispatch.js';
function fixture(attempts = 0, status = 'pending') {
  const event = { id: 'event-id', event_type: 'order.created', status, attempts, payload: { orderId: 'order-id', requestId: 'request-1', traceparent: '00-12345678901234567890123456789012-1234567890123456-01' } };
  const query = vi.fn(async (sql: string, _params?: unknown[]) => ({ rows: sql.includes('FROM outbox') ? [event] : sql.includes('FROM orders') ? [{ status: 'pending' }] : [], rowCount: 1 }));
  const release = vi.fn();
  const pool = { connect: async () => ({ query, release }) } as unknown as Pool;
  const add = vi.fn(async () => ({}));
  const getJob = vi.fn(async (): Promise<unknown> => undefined);
  return { pool, query, release, add, getJob, queue: { add, getJob } as unknown as Queue, event };
}
describe('durable outbox dispatch', () => {
  it('preserves trace payload and stable event id, retaining jobs for reconciliation', async () => {
    const f = fixture(); await dispatch(f.pool, f.queue);
    expect(f.add).toHaveBeenCalledWith('order.created', f.event.payload,
      expect.objectContaining({ jobId: 'event-id', attempts: 3, removeOnComplete: false, removeOnFail: false }));
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('attempts=attempts+1'), ['event-id', 'published', null, 1000]);
    expect(f.query).toHaveBeenLastCalledWith('COMMIT'); expect(f.release).toHaveBeenCalledOnce();
  });
  it('persists retry backoff when publication fails', async () => {
    const f = fixture(2); f.add.mockRejectedValueOnce(new Error('private connection string'));
    await dispatch(f.pool, f.queue);
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('attempts=attempts+1'), ['event-id', 'pending', 'queue_unavailable', 4000]);
  });
  it('terminally fails outbox and pending order after the final publication attempt', async () => {
    const f = fixture(4); f.add.mockRejectedValueOnce(new Error('offline')); await dispatch(f.pool, f.queue);
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining("status='failed',last_error"), ['event-id', 'publication_exhausted']);
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining("status IN ('pending','processing')"), ['order-id']);
  });
  it('recovers enqueue-before-commit crash by finding the existing job without republishing', async () => {
    const f = fixture(); f.getJob.mockResolvedValue({ getState: async () => 'waiting' }); await dispatch(f.pool, f.queue);
    expect(f.add).not.toHaveBeenCalled();
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining("status='published'"), ['event-id']);
  });
  it('reconciles exhausted jobs after restart', async () => {
    const f = fixture(1, 'published'); f.getJob.mockResolvedValue({ getState: async () => 'failed' }); await dispatch(f.pool, f.queue);
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining("status='failed',last_error"), ['event-id', 'job_exhausted']);
  });
  it('requeues lost queue data within persisted budget', async () => {
    const f = fixture(1, 'published'); await dispatch(f.pool, f.queue); expect(f.add).toHaveBeenCalledOnce();
    const exhausted = fixture(5, 'published'); await dispatch(exhausted.pool, exhausted.queue);
    expect(exhausted.add).not.toHaveBeenCalled();
    expect(exhausted.query).toHaveBeenCalledWith(expect.stringContaining("status='failed',last_error"), ['event-id', 'publication_exhausted']);
  });
  it('does not declare an active job failed during a queue status outage', async () => {
    const f = fixture(5, 'published'); f.getJob.mockRejectedValue(new Error('offline')); await dispatch(f.pool, f.queue);
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining("last_error='queue_unavailable'"), ['event-id']);
    expect(f.query.mock.calls.some(([sql]) => sql.includes("SET status='failed'"))).toBe(false);
  });
  it('rolls back and releases on DB failure', async () => {
    const f = fixture(); f.query.mockRejectedValueOnce(new Error('DB unavailable'));
    await expect(dispatch(f.pool, f.queue)).rejects.toThrow('DB unavailable');
    expect(f.query).toHaveBeenCalledWith('ROLLBACK'); expect(f.release).toHaveBeenCalledOnce();
  });
});
