-- V34: bounce-notice flag on synced message metadata (phase 2). Additive only.
-- Rows synced before this migration keep delivery_notice = false until they are re-synced.
ALTER TABLE mail_messages ADD COLUMN IF NOT EXISTS delivery_notice boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_mail_messages_delivery_notice
    ON mail_messages (mailbox_id, sent_at DESC, id)
    WHERE delivery_notice = true;
