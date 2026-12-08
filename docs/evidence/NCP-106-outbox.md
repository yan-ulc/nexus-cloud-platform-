# NCP-106: durable dispatch correction

Date: 2026-12-08. Environment: local Windows, PostgreSQL/Redis Compose.
Baseline: 745c6c2; changes recorded in the commit containing this report.

API now commits orders and outbox together without publishing directly to Redis.
Worker dispatches pending outbox events in locked batches, marking published only
after enqueue. Publication failures increment attempts and stay pending for retry.
Stable event job IDs deduplicate publication; the consumer atomically completes
only pending/processing orders. Completed and failed orders are not regressed.
Completed/failed queue jobs are retained; retention policy remains to be added.

Verification:

- Worker Vitest: 3 tests passed (publication, Redis failure/retry, DB failure rollback).
- API and worker TypeScript builds: exit 0.
- `node --import tsx application/worker/src/check-idempotency.ts`: exit 0,
  PASS: duplicate delivery and terminal failed status.
  This uses PostgreSQL and rolls back synthetic records.

Limitations: Redis failure is mocked in unit tests; a full Redis outage/restart drill
has not run. Worker job retries are bounded at 3; failed jobs remain in BullMQ.
Outbox publication retries continue while pending. No claim of exactly-once delivery.

Rollback: stop the new worker before reverting code. No schema change or data deletion.
Do not revert to direct-only publishing with pending outbox events left undelivered.

Correction to prior evidence: an empty test suite exiting 0 is NOT RUN, not PASS.
The API's existing numeric literal test does not prove API behavior. Frontend
checkout was built but browser verification remains NOT RUN.
