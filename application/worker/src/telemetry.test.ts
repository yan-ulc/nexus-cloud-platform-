import { describe, it, expect, vi } from 'vitest';
import { trace, type Context, type Span, type Tracer } from '@opentelemetry/api';
import { traceCarrier, correlation, withOrderSpan } from './telemetry.js';
const traceparent = '00-12345678901234567890123456789012-1234567890123456-01';
describe('worker telemetry hooks', () => {
  it('carries valid W3C context and bounded correlation', () => {
    expect(traceCarrier({ traceparent, tracestate: 'vendor=value' })).toEqual({ traceparent, tracestate: 'vendor=value' });
    expect(correlation({ traceparent, requestId: 'request-1' })).toEqual({ traceId: '12345678901234567890123456789012', requestId: 'request-1' });
  });
  it('rejects invalid context and log injection', () => {
    expect(traceCarrier({ traceparent: '00-' + '0'.repeat(32) + '-1234567890123456-01' })).toEqual({});
    expect(correlation({ requestId: 'secret\nline' })).toEqual({});
  });
  it('works without an SDK and preserves operation failures', async () => {
    await expect(withOrderSpan('order.process', { traceparent }, async () => 42)).resolves.toBe(42);
    await expect(withOrderSpan('order.process', { traceparent }, async () => { throw new Error('failure'); })).rejects.toThrow('failure');
  });
  it('passes the remote parent to the tracer and ends failed spans without recording sensitive errors', async () => {
    const span = { setStatus: vi.fn(), end: vi.fn() };
    let parent: Context | undefined;
    const tracer = { startActiveSpan: (_name: string, _options: unknown, ctx: Context, callback: (value: Span) => unknown) => {
      parent = ctx; return callback(span as unknown as Span);
    } } as unknown as Tracer;
    const spy = vi.spyOn(trace, 'getTracer').mockReturnValue(tracer);
    try {
      await expect(withOrderSpan('order.process', { traceparent }, async () => { throw new Error('private password'); })).rejects.toThrow();
      expect(trace.getSpanContext(parent!)).toMatchObject({ traceId: '12345678901234567890123456789012', spanId: '1234567890123456', isRemote: true });
      expect(span.end).toHaveBeenCalledOnce();
      expect(JSON.stringify(span.setStatus.mock.calls)).not.toContain('private');
    } finally { spy.mockRestore(); }
  });
});
