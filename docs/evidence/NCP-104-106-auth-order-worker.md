# NCP-104–NCP-106 Auth, Checkout, and Worker Evidence

Date: 2026-12-08
Environment: local Docker PostgreSQL/Redis, Node.js API and worker

## Verified behavior

- Customer registration creates a `customer` user with a bcrypt password hash.
- Login returns a bearer token.
- Checkout requires authentication and `Idempotency-Key`.
- Checkout writes order, order items, stock decrement, and outbox event in one PostgreSQL transaction.
- Repeating the same idempotency key returns the existing order instead of creating a duplicate.
- Redis/BullMQ job is consumed by the worker.
- Worker changes the order status from `pending` to `processing` to `completed`.

## Smoke result

Synthetic request:

```text
email: demo@nexus.local
product_id: 1
quantity: 1
idempotency_key: smoke-001
```

Observed:

```text
registered=demo@nexus.local role=customer
order=d053fc48-ffd7-4723-ad56-d9e2b05a46b7 status=pending idempotent=True
worker event: order_job_processed
database status: completed
total_minor: 899900
```

No real customer or payment data was used.
