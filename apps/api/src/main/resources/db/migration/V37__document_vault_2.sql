-- V37: Enterprise Document Vault 2.0 (Zero-Trust, Lifecycle, Versioning, Sharing & Metrics)
-- Forward-only, additive schema migration.

-- 1. Enhance document_records
ALTER TABLE document_records
  ADD COLUMN IF NOT EXISTS department varchar(30) NOT NULL DEFAULT 'GLOBAL',
  ADD COLUMN IF NOT EXISTS version_count int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by varchar(80),
  ADD COLUMN IF NOT EXISTS is_quarantined boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS quarantine_reason varchar(255),
  ADD COLUMN IF NOT EXISTS retention_until timestamptz;

CREATE INDEX IF NOT EXISTS idx_document_records_dept ON document_records(department) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_document_records_class ON document_records(classification) WHERE deleted_at IS NULL;

-- 2. Document Version History
CREATE TABLE IF NOT EXISTS document_versions (
  id uuid PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES document_records(id) ON DELETE CASCADE,
  version_number int NOT NULL,
  file_name varchar(255) NOT NULL,
  storage_path varchar(500) NOT NULL,
  content_type varchar(120) NOT NULL,
  size_bytes bigint NOT NULL,
  checksum_sha256 varchar(64) NOT NULL,
  created_by varchar(80) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  comment varchar(255),
  CONSTRAINT uq_doc_version UNIQUE (document_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_doc_versions_doc ON document_versions(document_id, version_number DESC);

-- 3. Enhance document_access_tokens for hashed tokens and atomic one-time consumption
ALTER TABLE document_access_tokens
  ADD COLUMN IF NOT EXISTS token_hash varchar(64),
  ADD COLUMN IF NOT EXISTS version_id uuid REFERENCES document_versions(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS used_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_single_use boolean NOT NULL DEFAULT true;

UPDATE document_access_tokens
  SET token_hash = token
  WHERE token_hash IS NULL;

CREATE INDEX IF NOT EXISTS idx_doc_tokens_hash ON document_access_tokens(token_hash) WHERE used = false AND revoked = false;

-- 4. Document Explicit Shares for Zero-Trust Cross-Department Access
CREATE TABLE IF NOT EXISTS document_shares (
  id uuid PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES document_records(id) ON DELETE CASCADE,
  grantee_type varchar(20) NOT NULL CHECK (grantee_type IN ('USER', 'DEPARTMENT', 'ROLE')),
  grantee_id varchar(80) NOT NULL,
  permission_level varchar(20) NOT NULL CHECK (permission_level IN ('VIEW', 'DOWNLOAD', 'EDIT', 'ADMIN')),
  granted_by varchar(80) NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_doc_shares_lookup ON document_shares(document_id, grantee_type, grantee_id) WHERE revoked = false;

-- 5. Seed new document permissions
INSERT INTO permission_definitions (id, domain, resource, action, description) VALUES
  ('document.file.restore', 'document', 'file', 'restore', 'Restore soft-deleted enterprise documents'),
  ('document.file.permanent_delete', 'document', 'file', 'permanent_delete', 'Permanently purge documents meeting retention policy'),
  ('document.file.share', 'document', 'file', 'share', 'Grant cross-department or external access to documents')
ON CONFLICT (id) DO NOTHING;

-- Seed role grants
INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'ADMIN', 'document.file.restore'),
  (gen_random_uuid(), 'ADMIN', 'document.file.permanent_delete'),
  (gen_random_uuid(), 'ADMIN', 'document.file.share'),
  (gen_random_uuid(), 'MANAGEMENT', 'document.file.restore'),
  (gen_random_uuid(), 'MANAGEMENT', 'document.file.share'),
  (gen_random_uuid(), 'SOURCING', 'document.file.share'),
  (gen_random_uuid(), 'LOGISTICS', 'document.file.share'),
  (gen_random_uuid(), 'BD', 'document.file.share'),
  (gen_random_uuid(), 'FINANCE', 'document.file.share')
ON CONFLICT (role, permission_id) DO NOTHING;

-- 6. Seed Department Root Folders
INSERT INTO document_folders (id, name, parent_id, department_scope, created_by) VALUES
  ('10000000-0000-4000-8000-000000000010', 'Global Corporate Repository', NULL, 'GLOBAL', 'system'),
  ('10000000-0000-4000-8000-000000000020', 'Sourcing & Vendor Compliance', NULL, 'SOURCING', 'system'),
  ('10000000-0000-4000-8000-000000000030', 'Logistics & Trade Documents', NULL, 'LOGISTICS', 'system'),
  ('10000000-0000-4000-8000-000000000040', 'Financial Records & Invoices', NULL, 'FINANCE', 'system'),
  ('10000000-0000-4000-8000-000000000050', 'Business Development & Client Contracts', NULL, 'BD', 'system')
ON CONFLICT (id) DO NOTHING;
