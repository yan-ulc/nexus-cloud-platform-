# API integration harness

Run from repository root after installing API workspace dependencies:

```powershell
$env:TEST_DATABASE_URL = 'postgres://<test-user>:<test-password>@127.0.0.1:5432/<test-database>'
node --import tsx --test tests/integration/api.test.ts
```

The harness requires real PostgreSQL and a role allowed to create schemas (and pgcrypto if not installed). It creates a random `api_test_*` schema, applies migrations 001 and 002, starts the actual Express app on an ephemeral loopback port, exercises HTTP requests concurrently, and drops only that schema afterward. Never point it at a production database. It does not require a separately running API or worker. It fails explicitly when TEST_DATABASE_URL is absent.

Default image tests use an in-memory ImageStore to exercise authorization, validation and HTTP proxy behavior. To exercise the actual S3 SDK adapter against an existing **test** bucket, also set TEST_S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY. Uploaded random objects remain in that test bucket; use the test bucket's lifecycle policy for cleanup. The harness does not create or delete buckets.

API runtime dependencies added by the parent task: `@aws-sdk/client-s3`, `@opentelemetry/api`. No test framework dependency is required beyond the existing `tsx` loader and Node test runner. The parent migration runner must discover/apply `application/db/migrations/002_api.sql` after 001.

Observability: metrics and JSON logs are available without a collector. OpenTelemetry API spans and context extraction/injection are hooks; initialize an OTel SDK/context manager/propagator before server import (for example using an external Node preload) to export traces. The API does not silently claim that OTLP export is configured. Outbox payloads carry traceparent when an active propagator supplies one. Readiness checks PostgreSQL and image storage when configured; the API writes the outbox and does not connect to the worker queue directly.
