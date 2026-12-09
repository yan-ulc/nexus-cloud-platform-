# Nexus Cloud Platform

Nexus Cloud Platform is a production-style infrastructure learning project for a synthetic e-commerce workload.

The project is local-first. Cloud deployment, public exposure, and any billable resource require explicit approval and verified quotas.

## Current status

Phase 01 implementation and closeout verification are in progress. The gate is **PENDING parent results**, not PASS. Historical checks do not establish final acceptance.

See:

- [`blueprint.md`](blueprint.md) — source of truth and roadmap
- [`docs/progress.md`](docs/progress.md) — current execution status
- [`docs/versions.md`](docs/versions.md) — verified tool and dependency versions

## Local startup

Prerequisites: npm, Docker Engine/Desktop running with Compose, and free ports 5173, 8081, 5432, 6379 and 9002. Root development dependencies provide a project-local Node runtime; see [versions](docs/versions.md).

```powershell
npm ci
npm run dev
```

The launcher (`scripts/local.mjs`) starts dependency containers, runs migrations and synthetic seed, then starts API, worker and frontend. Open `http://localhost:5173`; API health/readiness use `http://localhost:8081/health` and `/ready`. These are the intended steps; final clean-checkout verification remains pending.

The launcher generates ignored `.local/runtime.json` secrets and preserves existing database volumes. Existing databases/storage require matching credentials configured privately; see `node scripts/local.mjs --help`. Never paste credentials into evidence. Ctrl+C stops application children; dependency containers and volumes remain. Do not delete volumes as a troubleshooting shortcut.

Storage image selection is under verification: a cached MinIO image was available while a fresh pull failed. The parent is testing an alternative; warm-cache startup does not prove reproducibility.

## Verification and references

```powershell
npm run build
npm test
node scripts/inventory.mjs
```

Inventory emits installed npm versions, declared licenses, direct declaration owners, other installed dependencies and declared ports. It does not load runtime credentials, query registries or probe services. Missing license metadata is `UNKNOWN`; this is not a security scan.

- [Architecture](docs/architecture/phase01.md)
- [Pending acceptance gates and evidence corrections](docs/evidence/phase01.md)
- [Local services decision](docs/adr/ADR-002-phase01-local-services.md)
- [Security scope](SECURITY.md)
- [Changelog](CHANGELOG.md)

Application containers, Linux services, Kubernetes, CI/CD, managed telemetry and cloud deployment belong to later phases. No production resilience or public deployment is claimed.
