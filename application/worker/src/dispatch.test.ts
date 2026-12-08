import { describe, it, expect, vi } from 'vitest';
import type { Pool } from 'pg';
import type { Queue } from 'bullmq';
import { dispatch } from './dispatch.js';

function fixture() {
  const event = { id: 'event-id', payload: { orderId: 'order-id' } };
  const query = vi.fn(async (sql: string) => ({ rows: sql.startsWith('SELECT') ? [event] : [] }));
  const release = vi.fn();
  const pool = { connect: async () => ({ query, release }) } as unknown as Pool;
  const add = vi.fn(async () => ({}));
  return { pool, query, release, add, queue: { add } as unknown as Queue, event };
}
describe('outbox dispatch', () => {
  it('marks published only after enqueue and uses a stable event id', async () => {
    const f = fixture();
    await dispatch(f.pool, f.queue);
    expect(f.add).toHaveBeenCalledWith('order.created', f.event.payload,
      expect.objectContaining({ jobId: 'event-id', attempts: 3 }));
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining("status='published'"), ['event-id']);
    expect(f.query).toHaveBeenLastCalledWith('COMMIT');
    expect(f.release).toHaveBeenCalledOnce();
  });
  it('leaves events pending on Redis failure, then publishes on retry', async () => {
    const f = fixture();
    f.add.mockRejectedValueOnce(new Error('Redis offline'));
    await dispatch(f.pool, f.queue);
    expect(f.query.mock.calls.some(([sql]) => sql.includes("status='published'"))).toBe(false);
    expect(f.query).toHaveBeenCalledWith('UPDATE outbox SET attempts=attempts+1 WHERE id=$1', ['event-id']);
    await dispatch(f.pool, f.queue);
    expect(f.add).toHaveBeenCalledTimes(2);
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining("status='published'"), ['event-id']);
  });
  it('rolls back and releases the connection on database failure', async () => {
    const f = fixture();
    f.query.mockRejectedValueOnce(new Error('DB unavailable'));
    await expect(dispatch(f.pool, f.queue)).rejects.toThrow('DB unavailable');
    expect(f.query).toHaveBeenCalledWith('ROLLBACK');
    expect(f.release).toHaveBeenCalledOnce();
  });
});
