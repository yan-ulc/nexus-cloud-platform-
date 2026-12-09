# Phase 01 local architecture

Status: implementation under integration; runtime acceptance PENDING (2026-12-08).

```mermaid
flowchart LR
  Browser[Browser :5173] --> Frontend[Vite / React frontend]
  Browser --> API[Host API :8081]
  API --> PG[(PostgreSQL :5432)]
  API --> Storage[S3-compatible storage :9000]
  PG --> Dispatcher[Host outbox dispatcher]
  Dispatcher --> Redis[(Redis :6379)]
  Redis --> Consumer[Host worker consumer]
  Consumer --> PG
```

API, worker and frontend run as host processes. Compose supplies persistent PostgreSQL, Redis and object storage. Data ports are declared on `127.0.0.1` only; the storage console is not published. Worker has no HTTP listener. Host API/frontend binding needs parent verification: a localhost URL does not prove loopback binding.

Checkout is designed to commit order, items, stock and outbox atomically. The dispatcher publishes to BullMQ; delivery is at least once and the consumer must tolerate duplicates. Retry bounds, restart recovery, contention and failed-job handling require current integration evidence.

Images use an S3-compatible adapter with synthetic objects. The original cached MinIO digest does not prove fresh-pull availability; alternative image, digest and license verification are pending.

`scripts/local.mjs` supplies configuration, migrations, seed and process startup. Credentials stay in ignored `.local/runtime.json`; inventory does not read that directory. Existing volumes are preserved. Reverting code does not reverse migrations; never reset existing data without authorization.

Metrics and tracing hooks are Phase 01 scope; collectors, dashboards and alerts belong to later phases. No public TLS, multi-node resilience or cloud acceptance is implied.

See [ADR-002](../adr/ADR-002-phase01-local-services.md), [versions](../versions.md) and [pending gates](../evidence/phase01.md).
