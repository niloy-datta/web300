-- V40: Case-insensitive staff identity and fail-closed provenance for legacy vault audit rows.
-- Forward-only. V1-V39 are not modified.

-- 1. Staff usernames must be unique ignoring case.
--    Authorization lists (COMMISSION_AUTHORIZED_USERS) and the Document Vault resolve usernames
--    case-insensitively. Without this constraint an administrator could create "Commission-Lead"
--    next to the authorized "commission-lead" and obtain commission access. Existing case
--    variants cannot be merged automatically (which account is legitimate is a human decision),
--    so the upgrade stops with guidance instead of guessing.
DO $$
DECLARE
  duplicates text;
BEGIN
  SELECT string_agg(lower_name, ', ') INTO duplicates
  FROM (
    SELECT lower(username) AS lower_name FROM staff_users
    GROUP BY lower(username) HAVING count(*) > 1
  ) d;
  IF duplicates IS NOT NULL THEN
    RAISE EXCEPTION 'V40 blocked: staff usernames differ only by case (%). Disable or rename the unintended accounts, then re-run the migration.', duplicates;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_users_username_ci ON staff_users (lower(username));

-- 2. Audit rows whose commission scope cannot be proven.
--    V39 derived commission_scoped from surviving document rows. Documents purged before V39 left
--    rows that can no longer be classified: their PERMANENT_DELETE row had document_id NULL (it
--    carries the file name in detail), and their other rows reference a document that no longer
--    exists. Purges since V39 always write PERMANENT_DELETE with the document id and a correct
--    scope, so they are not affected. Nothing is deleted or rewritten; uncertain rows are only
--    restricted to commission members (fail closed).
ALTER TABLE document_audit_logs
  ADD COLUMN IF NOT EXISTS provenance_unverified boolean NOT NULL DEFAULT false;

UPDATE document_audit_logs
  SET provenance_unverified = true
  WHERE commission_scoped = false
    AND action = 'PERMANENT_DELETE'
    AND document_id IS NULL;

UPDATE document_audit_logs a
  SET provenance_unverified = true
  WHERE a.commission_scoped = false
    AND a.document_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM document_records r WHERE r.id = a.document_id)
    AND NOT EXISTS (
      SELECT 1 FROM document_audit_logs p
      WHERE p.document_id = a.document_id AND p.action = 'PERMANENT_DELETE'
    );
