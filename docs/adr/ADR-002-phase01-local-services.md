# ADR-002: Phase 01 local services

Accepted: 2026-12-08, under owner instruction to finish phase 01.

Use Redis (owner preference) with BullMQ and a PostgreSQL transactional outbox.
Use a local MinIO S3-compatible service for synthetic product images. Bind data
ports to loopback; do not expose its console. MinIO is AGPL-3.0; this lab uses
its unmodified container. No cloud subscription or billing is involved.

Use generated, ignored local configuration for signing and storage credentials.
Preserve existing database volumes and their credentials; fresh environments
generate credentials. Code must not embed operational secrets.

Use a project-local pinned Node 22 runtime and current patched Vitest because
the host Node 20.18 and old test dependencies do not meet the updated toolchain.
This does not replace the user's global Node installation.

Application processes run on the host in phase 01; Compose supplies data services.
Application Dockerfiles/systemd deployment remain in later blueprint phases.
OTel hooks and local metrics are phase 01; managed telemetry and alerts are phase 09.
