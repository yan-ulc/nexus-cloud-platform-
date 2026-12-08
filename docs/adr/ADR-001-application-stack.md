# ADR-001: Minimal application stack

Status: Accepted for local MVP
Date: 2026-12-08

## Decision

Build Nexus Commerce from scratch using React with Vite, an Express/TypeScript API, PostgreSQL, Redis, and a BullMQ-compatible worker.

## Rationale

- The workload is synthetic and intentionally small so infrastructure work remains the primary learning goal.
- Vite provides a lightweight React development/build workflow; it is replaceable and is not treated as an architectural dependency.
- PostgreSQL stores durable business data. Prices use integer minor currency units.
- Redis is used for queue/cache concerns only. Orders remain durable in PostgreSQL.
- The worker is isolated from the public HTTP surface and will consume order jobs asynchronously.
- Docker Compose provides the first reproducible local boundary before Kubernetes.

## Constraints

The workstation has 5.88 GB RAM and only 9.73 GB free on C:. The local MVP must remain small, use synthetic data, and place project/container storage on D: where possible. Docker runtime verification is pending because Docker Desktop is not currently running.

## Consequences

Authentication, checkout, migrations, outbox/idempotency, image storage, and observability will be added incrementally. Redis version and package versions are recorded from the lockfile at adoption time; no cloud or public service is required for this phase.
