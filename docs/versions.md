# Verified Versions

| Tool | Version | Verification |
|---|---|---|
| Host Node.js | v20.18.0 | `node --version` |
| Project Node dependency | 22.23.5 | root `package.json` and lockfile |
| npm | 11.6.2 | `npm --version` |
| Docker CLI | 29.7.2 | `docker --version` |
| Docker Compose | v5.4.0 | `docker compose version` |
| Vite | 6.4.6 | workspace build output |
| Vitest | 4.1.12 | workspace test output |
| Playwright | 1.58.2 | root lockfile; browser launch remains blocked on this host |

Local Compose services bind to loopback: PostgreSQL 5432, Redis 6379, and storage 9002 (container port 9000). The cached MinIO image ran successfully; a fresh pull from its former upstream repository was not independently verified.
