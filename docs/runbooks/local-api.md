# Local API startup

Start PostgreSQL and Redis:

```powershell
docker compose -f application/compose.yaml up -d --wait
```

In the API terminal, set the development database URL matching Compose and
generate a signing key in process memory. Never use these lab database
credentials for public deployments.

```powershell
$env:APP_ENV = 'local'
$env:DATABASE_URL = 'postgres://nexus:nexus@localhost:5432/nexus'
$env:AUTH_SECRET = node -e "process.stdout.write(require('node:crypto').randomBytes(48).toString('hex'))"
npm --workspace application/api run migrate
npm --workspace application/api run dev
```

The secret is not printed or persisted. Generating a new one invalidates existing
tokens; log in again. The API does not automatically load application/.env.example.
Use an approved secret store for persistent environments.

In separate terminals run the worker and frontend:

```powershell
npm --workspace application/worker run dev
npm --workspace application/frontend run dev
```

Check /health and /ready at localhost:8080. Login/register share a 10-request
per-IP, 60-second limit. HTTP 429 includes Retry-After when the limit is reached.
This limiter is in memory and resets with the process. Multi-replica/shared
limiting and proxy trust configuration require further work.
