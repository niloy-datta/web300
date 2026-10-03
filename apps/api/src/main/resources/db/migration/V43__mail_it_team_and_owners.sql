-- V43: Mail Intelligence phase 2 — IT team sees every mailbox, mailbox owners see their own status.
-- Additive and backward-compatible. V32-V42 are not modified.
--
-- 1. IT team: a member monitors every registered mailbox (current and future) without per-mailbox rows.
--    Enabled ADMIN-role accounts are treated as IT team implicitly (business decision, Dec 2026).
-- 2. Mailbox owner: the staff member whose Tencent mailbox it is. The owner sees their own messages and
--    whether IT has checked each one, and may sign in with the mailbox address instead of the username.
-- 3. mail_effective_scopes: the single scope source every read query uses, so SQL-level enforcement stays.

CREATE TABLE mail_it_team (
  staff_id uuid PRIMARY KEY REFERENCES staff_users(id) ON DELETE CASCADE,
  granted_by varchar(80) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE mail_mailboxes
  ADD COLUMN owner_staff_id uuid REFERENCES staff_users(id) ON DELETE SET NULL;
CREATE INDEX idx_mail_mailboxes_owner ON mail_mailboxes(owner_staff_id);

CREATE VIEW mail_effective_scopes AS
  SELECT s.staff_id, s.mailbox_id
  FROM mail_mailbox_scopes s
  JOIN staff_users u ON u.id = s.staff_id AND u.enabled
  UNION
  SELECT t.staff_id, mb.id
  FROM mail_it_team t
  JOIN staff_users u ON u.id = t.staff_id AND u.enabled
  CROSS JOIN mail_mailboxes mb
  UNION
  SELECT u.id, mb.id
  FROM staff_users u
  CROSS JOIN mail_mailboxes mb
  WHERE u.role = 'ADMIN' AND u.enabled;
