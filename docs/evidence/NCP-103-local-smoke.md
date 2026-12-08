# NCP-103 Local Foundation Smoke Test

Date: 2026-12-08
Environment: Windows 11, Docker Desktop Linux engine, Node.js 20.18.0
Commit: pending until this evidence is committed

## Verification

Command:

```powershell
docker compose -f application/compose.yaml up -d --wait
docker compose -f application/compose.yaml ps
docker compose -f application/compose.yaml exec -T postgres psql -U nexus -d nexus -c "select count(*) as products from products;"
docker compose -f application/compose.yaml exec -T redis redis-cli ping
```

Observed:

- PostgreSQL: `healthy`
- Redis: `healthy`
- Seed products: `3`
- Redis response: `PONG`

API verification:

```powershell
GET http://localhost:8080/health  -> { status: "ok" }
GET http://localhost:8080/ready   -> { status: "ready" }
GET http://localhost:8080/api/products -> product_count=3
```

Result: PASS for the local API foundation and database/Redis dependencies.
