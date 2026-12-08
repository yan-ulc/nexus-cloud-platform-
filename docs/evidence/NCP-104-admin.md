# NCP-104 admin bootstrap and authorization verification

Date: 2026-12-08. Baseline: a1ecfb0.
Environment: Windows, local API localhost:8081, Compose PostgreSQL.

Implemented explicit admin bootstrap with bcrypt hashing, validation, and refusal
to overwrite existing accounts. Secrets are not printed by the CLI.

Command: node --import tsx application/api/src/check-admin.ts
Result: exit 0.

Observed checks:

- Duplicate bootstrap refused; original login still succeeds.
- Admin login returns admin role.
- Registration requesting admin role creates a customer.
- Anonymous product creation: 401.
- Customer product creation/update: 403.
- Admin product creation: 201; update: 200.
- PostgreSQL confirms denied customer update did not change stock.

The test cleans up only its uniquely identified synthetic fixtures. No permanent
admin was created. API TypeScript build: exit 0.

NCP-104 is still incomplete: OpenAPI, product detail/pagination, full CRUD/UI and
broader checkout verification remain. This report proves only the scenarios above.
