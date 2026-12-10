# Phase 02 preparation evidence

Date: 2026-12-10 (Asia/Jakarta).

## Current result

Phase 02 is `IN_PROGRESS`. Production artifacts are committed under `ops/phase02/`:

- `nexus-api.service` and `nexus-worker.service` run as non-root `nexus:nexus` services with restart policy and protected environment files.
- `nexus-nginx.conf` serves the production frontend and proxies `/api/` to the API loopback port.
- `healthcheck.sh` verifies API health/readiness/metrics and frontend reachability.
- `README.md` documents the intended Ubuntu/WSL2 installation and verification flow.

`npm run build` passed for API, worker, and frontend. Full Linux service acceptance is not claimed because the workstation currently exposes only the `docker-desktop` WSL2 distribution; no Ubuntu/disposable Linux host is available for systemd, Nginx, SSH, firewall, and `ss` evidence.
