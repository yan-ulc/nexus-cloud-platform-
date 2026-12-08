# NCP-104–NCP-108 Frontend, Migration, and Authorization Evidence

Date: 2026-12-08

## Verification

- `npm --workspace application/api run migrate` — PASS; `001_initial.sql` applied idempotently.
- `npm run build` — PASS for API, worker, and frontend.
- API test — PASS, 1 test.
- Worker test — PASS with no test files; command exits successfully.
- Frontend test — PASS with no test files; command exits successfully.
- Customer registration role — `customer`.
- Customer request to `POST /api/admin/products` — HTTP `403`.

The frontend now supports customer login, product selection, and a one-item checkout flow. Migration execution is separated from the initial database bootstrap and can be rerun with `npm --workspace application/api run migrate`.
