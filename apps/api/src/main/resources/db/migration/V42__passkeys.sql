CREATE TABLE auth_passkeys (
  credential_id bytea PRIMARY KEY,
  staff_id uuid NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  public_key bytea NOT NULL,
  sign_count bigint NOT NULL CHECK (sign_count >= 0),
  label varchar(80) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX auth_passkeys_staff_idx ON auth_passkeys(staff_id);

CREATE TABLE auth_passkey_challenges (
  staff_id uuid NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('register', 'login')),
  id uuid NOT NULL,
  state text NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (staff_id, purpose)
);

CREATE TABLE auth_passkey_management_limits (
  staff_id uuid PRIMARY KEY REFERENCES staff_users(id) ON DELETE CASCADE,
  next_attempt_at timestamptz NOT NULL
);
