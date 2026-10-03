-- One-time password recovery links. Only a SHA-256 hash of each link token is stored.
CREATE TABLE auth_password_recovery (
    token_hash  BYTEA PRIMARY KEY,
    staff_id    UUID NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
    issued_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL,
    used_at     TIMESTAMPTZ
);

CREATE INDEX auth_password_recovery_staff_idx ON auth_password_recovery (staff_id, issued_at DESC);
CREATE INDEX auth_password_recovery_issued_idx ON auth_password_recovery (issued_at);
