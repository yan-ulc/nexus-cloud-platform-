# Versioned schema and synthetic fixtures

`npm --workspace application/api run migrate` requires DATABASE_URL and is the sole schema authority. It discovers numbered SQL files, locks one PostgreSQL session (advisory key 73010501; 30-second lock timeout), validates SHA-256 checksums against schema_migrations, and commits each version and ledger record atomically. Missing, renamed, modified or retroactively inserted applied migrations stop execution. Versions are append-only after deployment; SQL migrations must not include transaction control or nontransactional operations such as CREATE INDEX CONCURRENTLY.

Run `npx tsx application/db/seed.ts` separately from repository root after migration. It inserts only synthetic catalog fixtures, transactionally. Repeated runs preserve existing prices and stock; it creates no users or credentials.

Phase01 transition: 001 was previously an untracked bootstrap script with embedded fixtures. This change separates its seed before establishing the checksum ledger. Existing legacy databases retain their existing products; idempotent CREATE TABLE statements baseline their schema, but do not validate arbitrary manual schema drift. Back up retained databases and inspect schema before adoption. Do not change this baseline after the ledger is installed.

Rollback is forward-fix or restore from an independently verified backup. No automatic down migration or data deletion is provided. Application rollback must remain compatible with the expanded schema. Compose init.sql intentionally performs no schema writes. 002_api.sql is owned by the API agent; 003_worker.sql adds durable dispatcher scheduling and state constraints.
