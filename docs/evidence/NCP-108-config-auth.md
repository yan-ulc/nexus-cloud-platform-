# NCP-108 configuration and authentication guardrails

Date: 2026-12-08. Baseline: 7785765. Environment: local Windows/Node.

Removed the hardcoded JWT fallback. API startup now requires an explicit
PostgreSQL URL and a signing key of at least 32 characters; known placeholders
are rejected. Configuration errors report field names only. Port validation
rejects fractional, nonnumeric, and out-of-range values.

Login/register now share an in-memory per-IP limiter, 10 attempts per minute.
The existing numeric-literal test was removed because it did not exercise
application behavior.

Verification: API Vitest reports 12 passing tests covering configuration,
redacted errors, request limiting and window expiry. API TypeScript build
exit 0. No browser verification or production deployment is claimed.

Remaining: shared limiter for multi-replica deployment, full JWT/role integration
tests, worker configuration validation, and full phase-01 acceptance.
See docs/runbooks/local-api.md for the updated startup procedure.
