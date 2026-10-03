-- V38: Enterprise Vault Security Hardening (Hash-Only Token Persistence, Durable Quarantine & Audit Integrity)
-- Forward-only, additive/hardening migration.

-- 1. Secure legacy tokens: revoke all unconsumed legacy tokens
UPDATE document_access_tokens
  SET revoked = true
  WHERE used = false;

-- 2. Securely eliminate legacy raw bearer-token credentials where token_hash was backfilled directly from token in V37
UPDATE document_access_tokens
  SET token_hash = encode(sha256(token::bytea), 'hex')
  WHERE token IS NOT NULL;

-- 3. Drop primary key constraint on raw token
ALTER TABLE document_access_tokens
  DROP CONSTRAINT IF EXISTS document_access_tokens_pkey;

-- 4. Drop raw token column permanently
ALTER TABLE document_access_tokens
  DROP COLUMN IF EXISTS token;

-- 5. Enforce NOT NULL and Primary Key on token_hash
ALTER TABLE document_access_tokens
  ALTER COLUMN token_hash SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'pk_document_access_tokens'
  ) THEN
    ALTER TABLE document_access_tokens
      ADD CONSTRAINT pk_document_access_tokens PRIMARY KEY (token_hash);
  END IF;
END $$;

-- 6. Additional security and lookup indexes
CREATE INDEX IF NOT EXISTS idx_doc_tokens_hash_active
  ON document_access_tokens (token_hash)
  WHERE used = false AND revoked = false;

CREATE INDEX IF NOT EXISTS idx_doc_shares_doc_active
  ON document_shares (document_id)
  WHERE revoked = false;

CREATE INDEX IF NOT EXISTS idx_doc_records_quarantine
  ON document_records (is_quarantined)
  WHERE is_quarantined = true;

-- 7. Add status column to document_records for lifecycle visibility
ALTER TABLE document_records
  ADD COLUMN IF NOT EXISTS status varchar(30) NOT NULL DEFAULT 'ACTIVE';

-- 8. Add severity column to document_audit_logs
ALTER TABLE document_audit_logs
  ADD COLUMN IF NOT EXISTS severity varchar(20) NOT NULL DEFAULT 'INFO';

-- 9. Backward compatibility view for documents
CREATE OR REPLACE VIEW documents AS SELECT * FROM document_records;

CREATE OR REPLACE FUNCTION trg_documents_update()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE document_records
  SET folder_id = NEW.folder_id,
      entity_type = NEW.entity_type,
      entity_id = NEW.entity_id,
      file_name = NEW.file_name,
      storage_path = NEW.storage_path,
      content_type = NEW.content_type,
      size_bytes = NEW.size_bytes,
      checksum_sha256 = NEW.checksum_sha256,
      classification = NEW.classification,
      uploaded_by = NEW.uploaded_by,
      created_at = NEW.created_at,
      deleted_at = NEW.deleted_at,
      department = NEW.department,
      version_count = NEW.version_count,
      updated_at = NEW.updated_at,
      updated_by = NEW.updated_by,
      is_quarantined = NEW.is_quarantined,
      quarantine_reason = NEW.quarantine_reason,
      retention_until = NEW.retention_until,
      status = NEW.status
  WHERE id = OLD.id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_documents_update_view ON documents;
CREATE TRIGGER trg_documents_update_view
  INSTEAD OF UPDATE ON documents
  FOR EACH ROW
  EXECUTE FUNCTION trg_documents_update();
