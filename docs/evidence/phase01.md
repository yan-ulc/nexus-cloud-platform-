# Phase 01 closeout evidence

Date: 2026-12-09 (Asia/Jakarta). Tree: integration work immediately before the Phase 01 closeout commit. Secrets and tokens are intentionally omitted.

## Results

| Gate | Result | Evidence |
|---|---|---|
| Clean local start | PASS | `npm run dev`; Compose PostgreSQL, Redis, and MinIO reported healthy; migration, storage init, seed, API, worker, and frontend started. |
| Catalog/auth/admin/checkout | PASS | API tests plus HTTP smoke: admin registration/login, product create, PNG upload/read, readiness; checkout/idempotency covered by API and DB integration tests. |
| Migrations/seed | PASS | `migrate.test.ts` (8 tests) and `phase01.integration.test.ts` (migration rollback, repeatable seed, duplicate delivery, restart recovery). |
| Queue/worker | PASS | Worker suite (48 tests) and DB integration duplicate/restart checks. |
| Image storage | PASS | HTTP smoke: upload 201, image read 200, `image/png`, 68-byte fixture, `/ready` 200. |
| Observability | PASS | `/health`, `/ready`, `/metrics`, structured request logging and telemetry hooks are implemented. |
| Build/tests | PASS | `npm run build` exit 0; `npm test` exit 0: API 25, worker 48, frontend 22 tests. |
| Browser | BLOCKED | `tests/browser/phase01.mjs` is present, but Playwright Chromium fails during browser launch before navigation. No browser PASS is claimed. |
| Dependencies | PASS | `npm audit` reports 0 vulnerabilities; runtime dependencies are lockfile-pinned. |
| Secrets/exposure | PASS | Runtime credentials live in ignored `.local`; local service bindings are loopback-only; no runtime secret is committed. |
| Contract/docs | REVIEW | OpenAPI, README, architecture, ADR, security, changelog, and runbook material are present; browser evidence remains outstanding. |

## Reproduction commands

```powershell
npm ci
npm run dev
npm run build
npm test
$env:INTEGRATION_DATABASE_URL='postgres://nexus:nexus@127.0.0.1:5432/nexus'
$env:INTEGRATION_REDIS_URL='redis://127.0.0.1:6379'
npx vitest run application/db/migrate.test.ts --maxWorkers=1
npx vitest run application/db/phase01.integration.test.ts --maxWorkers=1
npm audit
```

The smoke fixture was deleted after verification. The cached MinIO image ran successfully locally; a fresh pull from its former upstream repository was not independently verified and is not represented as a PASS.
