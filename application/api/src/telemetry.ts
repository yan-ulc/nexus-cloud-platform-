import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { context, propagation, trace, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import type { RequestHandler } from 'express';
export function telemetry(log: (entry: object)=>void) {
  const counts = new Map<string,{count:number,sum:number,buckets:number[]}>();
  const bounds=[0.005,0.01,0.025,0.05,0.1,0.25,0.5,1,2.5,5,10];
  const middleware: RequestHandler = (req,res,next) => {
    const supplied=req.header('x-request-id');
    const requestId=supplied && /^[A-Za-z0-9._-]{1,128}$/.test(supplied) ? supplied : randomUUID();
    res.setHeader('x-request-id',requestId);
    const start=performance.now();
    const parent=propagation.extract(context.active(),req.headers);
    const span=trace.getTracer('nexus-api').startSpan('HTTP '+req.method,{kind:SpanKind.SERVER},parent);
    const ctx=trace.setSpan(parent,span);
    context.with(ctx,()=>propagation.inject(ctx,res,{set:(carrier,key,value)=>carrier.setHeader(key,value)}));
    let finished=false;
    const finish=()=>{
      if(finished) return; finished=true;
      const route=String(req.route?.path ?? 'unmatched');
      const status=res.writableFinished ? res.statusCode : 499;
      const duration=(performance.now()-start)/1000;
      const method=['GET','POST','PATCH','DELETE','PUT','OPTIONS','HEAD'].includes(req.method)?req.method:'OTHER';
      const labels=`method="${method}",route="${route}",status="${status}"`;
      const value=counts.get(labels)??{count:0,sum:0,buckets:bounds.map(()=>0)};
      value.count++;value.sum+=duration;bounds.forEach((b,i)=>{if(duration<=b)value.buckets[i]++;});counts.set(labels,value);
      span.updateName(method+' '+route);span.setAttributes({'http.request.method':method,'http.route':route,'http.response.status_code':status});
      if(status>=500)span.setStatus({code:SpanStatusCode.ERROR});
      const traceId=span.spanContext().traceId;
      span.end();
      log({event:'http_request',requestId,method,route,status,duration_ms:Math.round(duration*1000),...(traceId!=='0'.repeat(32)?{traceId}:{})});
    };
    res.once('finish',finish);res.once('close',finish);
    context.with(ctx,next);
  };
  return {middleware,render:()=>{
    const lines=['# TYPE nexus_http_requests_total counter','# TYPE nexus_http_request_duration_seconds histogram'];
    for(const [labels,v] of counts){
      lines.push(`nexus_http_requests_total{${labels}} ${v.count}`);
      bounds.forEach((b,i)=>lines.push(`nexus_http_request_duration_seconds_bucket{${labels},le="${b}"} ${v.buckets[i]}`));
      lines.push(`nexus_http_request_duration_seconds_bucket{${labels},le="+Inf"} ${v.count}`,`nexus_http_request_duration_seconds_sum{${labels}} ${v.sum}`,`nexus_http_request_duration_seconds_count{${labels}} ${v.count}`);
    }
    return lines.join('\n')+'\n';
  }};
}
