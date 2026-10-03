CREATE TABLE auth_email_otp (
    staff_id uuid PRIMARY KEY REFERENCES staff_users(id) ON DELETE CASCADE,
    challenge_id uuid NOT NULL,
    code_mac bytea NOT NULL CHECK (octet_length(code_mac) = 32),
    issued_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at > issued_at),
    used_at timestamptz
);
