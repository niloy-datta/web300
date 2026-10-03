-- V46: IT-issued device setup codes (a one-time "temporary access pass") and staff profile details.
-- Additive and forward-only. V1-V45 are not modified.
--
-- IT gives an employee a single-use, short-lived setup code. The employee types it once on a new device
-- after their password; that device is then trusted until IT removes it, and later sign-ins on it need only
-- the username and password. Only a SHA-256 of the code is stored.

CREATE TABLE auth_device_setup_codes (
  id uuid PRIMARY KEY,
  staff_id uuid NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  code_sha256 char(64) NOT NULL UNIQUE,
  issued_by uuid REFERENCES staff_users(id) ON DELETE SET NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  used_device_id uuid REFERENCES auth_devices(id) ON DELETE SET NULL,
  cancelled_at timestamptz
);
CREATE INDEX idx_auth_device_setup_codes_staff ON auth_device_setup_codes(staff_id, issued_at DESC);

-- Profile details IT records when it opens an account. Photos are small data URLs (JPEG/PNG/WebP).
ALTER TABLE staff_users
  ADD COLUMN full_name varchar(120),
  ADD COLUMN email varchar(254),
  ADD COLUMN photo text,
  ADD CONSTRAINT chk_staff_photo_size CHECK (photo IS NULL OR length(photo) <= 400000);
CREATE UNIQUE INDEX uq_staff_users_email ON staff_users(lower(email)) WHERE email IS NOT NULL;

INSERT INTO permission_definitions (id, domain, resource, action, description) VALUES
  ('security.device.setup_code', 'security', 'device', 'setup_code', 'Issue a one-time device setup code')
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_permission_grants (id, role, permission_id)
VALUES (gen_random_uuid(), 'ADMIN', 'security.device.setup_code')
ON CONFLICT (role, permission_id) DO NOTHING;
