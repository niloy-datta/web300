-- V33: Mail Intelligence query indexes (phase 1.5). Additive only; no data or constraint changes.

-- Mailbox + direction + date filters with stable ordering (sent_at DESC, id tie-break).
CREATE INDEX IF NOT EXISTS idx_mail_messages_mailbox_direction_sent
    ON mail_messages (mailbox_id, direction, sent_at DESC, id);

-- Per-IT-member history lookups ("what has this member viewed").
CREATE INDEX IF NOT EXISTS idx_mail_it_views_staff
    ON mail_it_views (staff_id, last_viewed_at DESC);

-- Audit listing by time across the scoped mailboxes.
CREATE INDEX IF NOT EXISTS idx_mail_view_events_viewed_at
    ON mail_view_events (viewed_at DESC);
