# Worker / migration handoff

Parent dependency: worker runtime requires `@opentelemetry/api`. The global API supplies hooks; register an SDK/exporter before importing worker.ts to export traces. Without a provider, tracing is a no-op. No new telemetry SDK/exporter dependency is required for Phase01 hooks.

API agent id01a2566c-3bc2-7403-a480-4da20629681d: persist `{ orderId, requestId, traceparent, tracestate? }` in the outbox JSON payload. Trace fields are top-level W3C strings. Use the active checkout span as the propagated parent. The dispatcher preserves the payload unchanged and the consumer extracts its remote parent. Logs emit sanitized requestId/traceId, never job payloads or exception messages.

Run migrations before API/worker. Parent should wire seed as `tsx ../db/seed.ts` in API workspace; direct root command: `npx tsx application/db/seed.ts`. Parent owns package.json / lockfile and overarching progress/evidence/ADR updates.

Worker startup requires DATABASE_URL and REDIS_URL; APP_ENV defaults local (local/dev/test/staging/prod). QUEUE_PREFIX defaults nexus-<APP_ENV> (all order producers must match). Retry settings: WORKER_JOB_ATTEMPTS=3 (1..10), WORKER_PUBLISH_ATTEMPTS=5 (1..20), WORKER_POLL_MS=1000 (100..60000), WORKER_CONCURRENCY=4 (1..32).

Outbox rows survive restarts. Publication uses a stable event UUID as BullMQ jobId, exponential bounded retry and persisted next_attempt_at. Jobs are retained for reconciliation/deduplication; introduce reviewed retention only after durable terminal status. Published rows are reconciled every five seconds. Missing queue jobs are re-published within the persisted publication budget. Failed/stalled-exhausted jobs become terminal failed outbox/order states. Queue status lookup outages defer reconciliation without declaring possibly active jobs failed. Completed and failed orders cannot regress under duplicate delivery. Failed is a dead-letter state; manual replay requires an explicit operational decision. No stock restoration is implied by worker failure.

The dispatcher locks bounded batches with SKIP LOCKED and keeps locks across short queue calls; queue requests fail fast. Worker lock order is outbox then order. Graceful shutdown drains work with a 30-second process deadline; an interrupted transaction rolls back and BullMQ stalled recovery can retry.
