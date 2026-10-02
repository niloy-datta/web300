-- V32: IT-only Mail Intelligence foundation (phase 1: metadata monitoring).
-- Additive and backward-compatible.
-- No role grants are added for mail permissions: access is deny-by-default and must be granted per staff member
-- through user_permission_overrides (ALLOW, with granted_by). Mailbox scope is a separate explicit table.
-- Remote mail flags are never written: this schema holds only SHL-side state.

INSERT INTO permission_definitions (id, domain, resource, action, description) VALUES
  ('mail.monitor.read', 'mail', 'monitor', 'read', 'View IT mail monitoring metadata for approved mailboxes'),
  ('mail.monitor.configure', 'mail', 'monitor', 'configure', 'Register approved mailboxes and run metadata sync')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE mail_mailboxes (
  id uuid PRIMARY KEY,
  address varchar(254) NOT NULL UNIQUE,
  display_name varchar(120) NOT NULL,
  imap_host varchar(120) NOT NULL DEFAULT 'imap.exmail.qq.com',
  imap_port integer NOT NULL DEFAULT 993 CHECK (imap_port BETWEEN 1 AND 65535),
  imap_ssl boolean NOT NULL DEFAULT true,
  inbound_folder varchar(120) NOT NULL DEFAULT 'INBOX',
  sent_folder varchar(120) NOT NULL DEFAULT 'Sent Messages',
  -- AES-GCM ciphertext of the mailbox IMAP authorization code. Never returned by any API.
  credential_ciphertext text,
  enabled boolean NOT NULL DEFAULT true,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_sync_status varchar(20) NOT NULL DEFAULT 'NEVER' CHECK (last_sync_status IN ('NEVER', 'OK', 'FAILED')),
  last_sync_error varchar(300),
  created_by varchar(80) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Explicit IT monitoring scope: a staff member may see a mailbox only through a row here.
CREATE TABLE mail_mailbox_scopes (
  staff_id uuid NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  mailbox_id uuid NOT NULL REFERENCES mail_mailboxes(id) ON DELETE CASCADE,
  granted_by varchar(80) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_id, mailbox_id)
);
CREATE INDEX idx_mail_scopes_mailbox ON mail_mailbox_scopes(mailbox_id);

-- Per-folder provider cursor. uid_validity changes reset the cursor safely.
CREATE TABLE mail_folder_sync_state (
  mailbox_id uuid NOT NULL REFERENCES mail_mailboxes(id) ON DELETE CASCADE,
  folder varchar(120) NOT NULL,
  uid_validity bigint NOT NULL,
  last_uid bigint NOT NULL DEFAULT 0,
  synced_at timestamptz,
  PRIMARY KEY (mailbox_id, folder)
);

-- Message metadata only. Provider identity is (mailbox, folder, uid_validity, uid); duplicates are impossible.
CREATE TABLE mail_messages (
  id uuid PRIMARY KEY,
  mailbox_id uuid NOT NULL REFERENCES mail_mailboxes(id) ON DELETE CASCADE,
  folder varchar(120) NOT NULL,
  direction varchar(10) NOT NULL CHECK (direction IN ('INBOUND', 'OUTBOUND')),
  uid_validity bigint NOT NULL,
  uid bigint NOT NULL,
  message_id_header varchar(400),
  sender varchar(400),
  recipients text,
  cc text,
  subject varchar(998),
  sent_at timestamptz,
  synced_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_mail_message_provider UNIQUE (mailbox_id, folder, uid_validity, uid)
);
CREATE INDEX idx_mail_messages_mailbox_sent ON mail_messages(mailbox_id, sent_at DESC);
CREATE INDEX idx_mail_messages_sent_at ON mail_messages(sent_at DESC);
CREATE INDEX idx_mail_messages_header_id ON mail_messages(message_id_header);

-- Global and per-IT-member view state. Local only; never written back to Tencent or Foxmail.
CREATE TABLE mail_it_views (
  message_id uuid NOT NULL REFERENCES mail_messages(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  first_viewed_at timestamptz NOT NULL,
  last_viewed_at timestamptz NOT NULL,
  view_count integer NOT NULL DEFAULT 1 CHECK (view_count > 0),
  PRIMARY KEY (message_id, staff_id)
);

-- Immutable viewing audit. RESTRICT foreign keys keep events from being cascaded away.
CREATE TABLE mail_view_events (
  id uuid PRIMARY KEY,
  message_id uuid NOT NULL REFERENCES mail_messages(id),
  staff_id uuid NOT NULL REFERENCES staff_users(id),
  actor varchar(80) NOT NULL,
  action varchar(20) NOT NULL CHECK (action IN ('VIEWED')),
  viewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_mail_view_events_message ON mail_view_events(message_id, viewed_at DESC);

CREATE FUNCTION mail_block_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'mail view events are immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_mail_view_events_immutable
  BEFORE UPDATE OR DELETE ON mail_view_events
  FOR EACH ROW EXECUTE FUNCTION mail_block_audit_mutation();
