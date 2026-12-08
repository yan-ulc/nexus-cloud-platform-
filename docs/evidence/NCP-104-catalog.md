# NCP-104 catalog endpoints

Baseline: f9383bd. Environment: local API port 8081 and Docker PostgreSQL.

Implemented bounded offset pagination (limit 1-100, default 20; offset 0-1000000)
and product detail by positive bigint id. Invalid input returns JSON 400,
missing product 404, and database unavailability 503.

Verification:

- API TypeScript build: exit 0.
- node --import tsx application/api/src/check-catalog.ts: exit 0.
  PASS: catalog pagination, product detail, invalid input, missing product.
- git diff --check: exit 0.

Initial attempts failed because API and then PostgreSQL were stopped.
API and Docker services were restarted; the complete check then passed.
No test records were created by this read-only catalog test.

docs/api/openapi.yaml documents the catalog endpoints only. Full auth/admin/order
contract remains pending. OpenAPI tooling validation and frontend pagination UI
are not yet verified. Phase 01 is still incomplete.
