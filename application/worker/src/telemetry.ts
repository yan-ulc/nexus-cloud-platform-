import { propagation, trace, SpanKind, SpanStatusCode, ROOT_CONTEXT } from '@opentelemetry/api';

export type OrderPayload = { orderId: string; requestId?: string; traceparent?: string; tracestate?: string };
export function traceCarrier(data: Partial<OrderPayload>): Record<string, string> {
  const carrier: Record<string, string> = {};
  if (typeof data.traceparent === 'string' && /^00-(?!0{32})[a-f0-9]{32}-(?!0{16})[a-f0-9]{16}-[a-f0-9]{2}$/.test(data.traceparent)) {
    carrier.traceparent = data.traceparent;
    if (typeof data.tracestate === 'string' && data.tracestate.length <= 512 && !/[\r\n]/.test(data.tracestate)) carrier.tracestate = data.tracestate;
  }
  return carrier;
}
export function correlation(data: Partial<OrderPayload>) {
  const carrier = traceCarrier(data);
  return {
    ...(typeof data.requestId === 'string' && /^[\w.-]{1,128}$/.test(data.requestId) ? { requestId: data.requestId } : {}),
    ...(carrier.traceparent ? { traceId: carrier.traceparent.split('-')[1] } : {}),
  };
}
export async function withOrderSpan<T>(name: string, data: Partial<OrderPayload>, action: () => Promise<T>): Promise<T> {
  const carrier = traceCarrier(data);
  let parent = propagation.extract(ROOT_CONTEXT, carrier);
  // Preserve remote parent even when no global W3C propagator has been registered yet.
  if (carrier.traceparent && !trace.getSpanContext(parent)) {
    const [, traceId, spanId, flags] = carrier.traceparent.split('-');
    parent = trace.setSpanContext(parent, { traceId, spanId, traceFlags: parseInt(flags, 16) & 1, isRemote: true });
  }
  return trace.getTracer('nexus-worker').startActiveSpan(name,
    { kind: name === 'order.process' ? SpanKind.CONSUMER : SpanKind.PRODUCER, attributes: { 'messaging.system': 'redis', 'messaging.destination.name': 'orders' } },
    parent, async span => {
      try { return await action(); }
      catch (error) { span.setStatus({ code: SpanStatusCode.ERROR, message: 'Order operation failed' }); throw error; }
      finally { span.end(); }
    });
}
