# Project Progress

Last updated: 2026-12-08

## Current phase

Phase 01 — Application foundation: `IN_PROGRESS`

## Current ticket

NCP-104: public catalog pagination and product detail implemented and HTTP-tested.
Partial OpenAPI contract: docs/api/openapi.yaml (catalog only).
Evidence: evidence/NCP-104-catalog.md. Full contract and storage remain pending.

NCP-104: admin bootstrap CLI and real HTTP/database authorization checks added.
Evidence: evidence/NCP-104-admin.md. API build and integration check passed.
Admin account creation is documented in runbooks/admin-bootstrap.md; no permanent
admin credential has been generated or stored.

NCP-108: explicit API configuration and authentication request limiting implemented.
12 API unit tests cover these changes; see evidence/NCP-108-config-auth.md.
Startup now requires a signing key; see runbooks/local-api.md.

Active implementation: NCP-106 durable outbox dispatcher and idempotent consumer.
Verification: see [outbox evidence](evidence/NCP-106-outbox.md).
Phase 01 gate remains incomplete: OpenAPI, storage adapter, configuration/security
hardening, meaningful API integration tests, and clean-start verification remain.
NCP-107 metrics/tracing also remain incomplete. Dockerfiles belong to phase 03.
Earlier references to empty test suites as PASS are corrected to NOT RUN.

NCP-101 — Assess workstation, existing web stack, GitHub account and budget.

Status: `IN_PROGRESS` — catalog, auth, checkout, idempotency, worker, frontend checkout, migration command, and customer authorization smoke-tested; image storage, admin test user, and broader integration tests remain.

## Status rules

- `TODO`: not started
- `IN_PROGRESS`: actively being worked on
- `BLOCKED`: cannot proceed safely; blocker and fallback must be documented
- `REVIEW`: implementation exists and evidence is awaiting review
- `DONE`: acceptance criteria pass with recorded evidence

Acceptance tests use `PASS`, `FAIL`, `BLOCKED`, or `NOT RUN`. No item is marked complete without reproducible evidence.

## Phase gates

| Phase | Outcome | Status |
|---|---|---|
| 01 | Reproducible local workload | IN_PROGRESS |
| 02 | Linux services and networking | TODO |
| 03 | Local multi-service containers | TODO |
| 04 | Secure cloud VM (conditional) | TODO |
| 05 | Terraform and Ansible rebuild | TODO |
| 06 | Kubernetes platform | TODO |
| 07 | CI/CD and GitOps | TODO |
| 08 | Security hardening | TODO |
| 09 | Observability | TODO |
| 10 | Reliability and performance | TODO |
| 11 | Backup and disaster recovery | TODO |
| 12 | FinOps and final delivery | TODO |

## Evidence convention

Evidence belongs under `docs/evidence/` or the relevant documentation directory. Each result must include date, environment, commit SHA, observed value, command, and actual output. Secrets must be redacted.
