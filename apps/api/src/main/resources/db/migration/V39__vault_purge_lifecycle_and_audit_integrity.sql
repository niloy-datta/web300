-- V39: Document Vault crash-safe purge lifecycle, audit integrity and legacy token closure.
-- Forward-only. Historical migrations (V1-V38) are not modified.

-- 1. Close the legacy bearer-token replay window.
--    V38 revoked only unused tokens. Multi-use tokens issued before V38 that had already been used
--    once (used = true, is_single_use = false) kept a hash of a raw value that was stored in
--    plaintext (and in backups) and remained replayable until expiry. Download tokens live at most
--    60 minutes, so revoking every token outstanding at upgrade time is safe; users re-issue.
UPDATE document_access_tokens
  SET revoked = true
  WHERE revoked = false;

-- 2. Reconcile lifecycle status for rows that existed before V38 added the column with
--    DEFAULT 'ACTIVE' (soft-deleted and quarantined rows were mislabelled as ACTIVE).
UPDATE document_records
  SET status = 'QUARANTINED'
  WHERE is_quarantined = true AND status = 'ACTIVE';

UPDATE document_records
  SET status = 'DELETED'
  WHERE deleted_at IS NOT NULL AND status = 'ACTIVE';

-- 3. Explicit, recoverable purge lifecycle:
--    ACTIVE -> DELETED (trash) -> PURGING (claimed, binaries being removed)
--           -> row deleted (complete) | PURGE_FAILED (retryable)
ALTER TABLE document_records
  ADD COLUMN IF NOT EXISTS purge_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS purge_requested_by varchar(80),
  ADD COLUMN IF NOT EXISTS purge_attempts int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS purge_last_error varchar(1000);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_document_records_status') THEN
    ALTER TABLE document_records
      ADD CONSTRAINT ck_document_records_status
      CHECK (status IN ('ACTIVE', 'DELETED', 'QUARANTINED', 'PURGING', 'PURGE_FAILED'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_document_records_purge_pending
  ON document_records (purge_requested_at)
  WHERE status IN ('PURGING', 'PURGE_FAILED');

-- 4. Audit integrity: details previously failed to persist above 255 characters (long file
--    names, multi-path purge errors). commission_scoped lets confidential commission activity be
--    withheld from non-commission readers even after the document row itself is purged.
ALTER TABLE document_audit_logs
  ALTER COLUMN detail TYPE varchar(2000);

ALTER TABLE document_audit_logs
  ADD COLUMN IF NOT EXISTS commission_scoped boolean NOT NULL DEFAULT false;

UPDATE document_audit_logs a
  SET commission_scoped = true
  FROM document_records r
  WHERE r.id = a.document_id AND r.entity_type = 'COMMISSION' AND a.commission_scoped = false;

CREATE INDEX IF NOT EXISTS idx_doc_audit_commission
  ON document_audit_logs (created_at DESC)
  WHERE commission_scoped = false;
