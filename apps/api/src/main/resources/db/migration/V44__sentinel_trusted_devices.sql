-- V44: SHL NEXUS SENTINEL — IT-controlled trusted device authentication.
-- Additive and forward-only. V1-V43 are not modified. Existing sessions, passwords and MFA secrets are kept.
--
-- A device is a browser profile holding a non-extractable ECDSA P-256 private key. The server stores only the
-- public key (SPKI DER). Login proves possession by signing a short-lived, single-use server challenge.

CREATE TABLE auth_devices (
  id uuid PRIMARY KEY,
  staff_id uuid NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  public_key bytea NOT NULL,
  public_key_sha256 char(64) NOT NULL UNIQUE,
  name varchar(80) NOT NULL,
  browser varchar(40),
  os varchar(40),
  mobile boolean NOT NULL DEFAULT false,
  status varchar(20) NOT NULL CHECK (status IN
    ('PENDING_APPROVAL','APPROVED','REJECTED','SUSPENDED','REVOKED','EXPIRED','COMPROMISED')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES staff_users(id) ON DELETE SET NULL,
  decision_reason varchar(255),
  -- Approval alone is not activation: the first login after approval repeats strong authentication.
  activated_at timestamptz,
  -- Last time this device completed strong (MFA) authentication; bounds the MFA-free window.
  last_strong_auth_at timestamptz,
  last_used_at timestamptz,
  expires_at timestamptz,
  policy_version integer NOT NULL DEFAULT 1,
  CHECK (length(public_key) BETWEEN 64 AND 200)
);
CREATE INDEX idx_auth_devices_staff ON auth_devices(staff_id, status);
CREATE INDEX idx_auth_devices_pending ON auth_devices(enrolled_at) WHERE status = 'PENDING_APPROVAL';

-- Anonymous, single-use, 60-second proof challenges. Issuing one reveals nothing about any account.
CREATE TABLE auth_device_challenges (
  id uuid PRIMARY KEY,
  nonce char(64) NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX idx_auth_device_challenges_expiry ON auth_device_challenges(expires_at);

-- Single-row, IT-configurable policy. Bounds are enforced here as well as in the API.
CREATE TABLE auth_device_policy (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  max_devices integer NOT NULL DEFAULT 3 CHECK (max_devices BETWEEN 1 AND 10),
  trust_days integer NOT NULL DEFAULT 30 CHECK (trust_days BETWEEN 1 AND 90),
  idle_minutes integer NOT NULL DEFAULT 30 CHECK (idle_minutes BETWEEN 5 AND 240),
  allow_mobile boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  updated_by uuid REFERENCES staff_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO auth_device_policy(id) VALUES (1);

-- Per-employee device limit set by IT; absent means the policy default.
CREATE TABLE auth_device_limits (
  staff_id uuid PRIMARY KEY REFERENCES staff_users(id) ON DELETE CASCADE,
  max_devices integer NOT NULL CHECK (max_devices BETWEEN 0 AND 10),
  allow_mobile boolean,
  updated_by uuid REFERENCES staff_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Sessions remember the device that proved possession, so revoking the device ends them immediately.
ALTER TABLE auth_sessions
  ADD COLUMN device_id uuid REFERENCES auth_devices(id) ON DELETE SET NULL,
  ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX idx_auth_sessions_device ON auth_sessions(device_id) WHERE device_id IS NOT NULL;

INSERT INTO permission_definitions (id, domain, resource, action, description) VALUES
  ('security.device.read', 'security', 'device', 'read', 'View registered devices and enrollment requests'),
  ('security.device.approve', 'security', 'device', 'approve', 'Approve a pending device enrollment'),
  ('security.device.reject', 'security', 'device', 'reject', 'Reject a pending device enrollment'),
  ('security.device.suspend', 'security', 'device', 'suspend', 'Suspend an approved device'),
  ('security.device.revoke', 'security', 'device', 'revoke', 'Revoke a device and end its sessions'),
  ('security.device.policy.update', 'security', 'device', 'policy.update', 'Change device policy and limits'),
  ('security.device.audit.read', 'security', 'device', 'audit.read', 'View device security history'),
  ('security.session.read', 'security', 'session', 'read', 'View active sessions of any employee'),
  ('security.session.revoke', 'security', 'session', 'revoke', 'End an individual employee session'),
  ('security.session.revoke_all', 'security', 'session', 'revoke_all', 'End every session of an employee'),
  ('security.permission.revoke', 'security', 'permission', 'revoke', 'Remove a user permission override'),
  ('security.role.assign', 'security', 'role', 'assign', 'Assign an employee role'),
  ('security.role.update', 'security', 'role', 'update', 'Change role permission grants'),
  ('security.incident.manage', 'security', 'incident', 'manage', 'Mark devices compromised and manage incidents')
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_permission_grants (id, role, permission_id)
SELECT gen_random_uuid(), 'ADMIN', p.id FROM permission_definitions p
WHERE p.id IN ('security.device.read','security.device.approve','security.device.reject',
  'security.device.suspend','security.device.revoke','security.device.policy.update',
  'security.device.audit.read','security.session.read','security.session.revoke',
  'security.session.revoke_all','security.permission.revoke','security.role.assign',
  'security.role.update','security.incident.manage')
ON CONFLICT (role, permission_id) DO NOTHING;
