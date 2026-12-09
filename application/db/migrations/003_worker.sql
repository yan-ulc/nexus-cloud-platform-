ALTER TABLE outbox ADD COLUMN next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE outbox ADD COLUMN last_error TEXT;
CREATE INDEX outbox_dispatch_due ON outbox(next_attempt_at,created_at) WHERE status='pending';
CREATE INDEX outbox_reconcile ON outbox(created_at) WHERE status='published';
ALTER TABLE outbox ADD CONSTRAINT outbox_status_check CHECK (status IN ('pending','published','completed','failed'));
ALTER TABLE outbox ADD CONSTRAINT outbox_attempts_check CHECK (attempts >= 0);
