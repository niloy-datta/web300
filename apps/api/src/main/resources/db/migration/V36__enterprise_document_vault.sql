-- V36: Enterprise Document Vault & Secure Attachment Infrastructure
-- Additive, forward-only migration.

CREATE TABLE IF NOT EXISTS document_folders (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL,
  parent_id uuid REFERENCES document_folders(id) ON DELETE CASCADE,
  department_scope varchar(30) NOT NULL DEFAULT 'GLOBAL',
  created_by varchar(80) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_folder_name_parent UNIQUE NULLS NOT DISTINCT (parent_id, name)
);
CREATE INDEX IF NOT EXISTS idx_document_folders_parent ON document_folders(parent_id);

CREATE TABLE IF NOT EXISTS document_records (
  id uuid PRIMARY KEY,
  folder_id uuid REFERENCES document_folders(id) ON DELETE SET NULL,
  entity_type varchar(40) NOT NULL DEFAULT 'GENERAL',
  entity_id uuid,
  file_name varchar(255) NOT NULL,
  storage_path varchar(500) NOT NULL,
  content_type varchar(120) NOT NULL,
  size_bytes bigint NOT NULL,
  checksum_sha256 varchar(64) NOT NULL,
  classification varchar(30) NOT NULL DEFAULT 'INTERNAL' CHECK (classification IN ('PUBLIC', 'INTERNAL', 'RESTRICTED', 'CONFIDENTIAL')),
  uploaded_by varchar(80) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_document_records_entity ON document_records(entity_type, entity_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_document_records_folder ON document_records(folder_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_document_records_created ON document_records(created_at DESC);

CREATE TABLE IF NOT EXISTS document_access_tokens (
  token varchar(64) PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES document_records(id) ON DELETE CASCADE,
  issued_to varchar(80) NOT NULL,
  expires_at timestamptz NOT NULL,
  used boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_doc_tokens_doc ON document_access_tokens(document_id);
CREATE INDEX IF NOT EXISTS idx_doc_tokens_expiry ON document_access_tokens(expires_at) WHERE used = false;

CREATE TABLE IF NOT EXISTS document_audit_logs (
  id uuid PRIMARY KEY,
  document_id uuid,
  actor varchar(80) NOT NULL,
  action varchar(40) NOT NULL,
  detail varchar(255),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_doc_audit_doc ON document_audit_logs(document_id);
CREATE INDEX IF NOT EXISTS idx_doc_audit_created ON document_audit_logs(created_at DESC);

-- Seed permissions
INSERT INTO permission_definitions (id, domain, resource, action, description) VALUES
  ('document.file.read', 'document', 'file', 'read', 'View and download authorized documents and attachments'),
  ('document.file.upload', 'document', 'file', 'upload', 'Upload files and link attachments to business records'),
  ('document.file.delete', 'document', 'file', 'delete', 'Delete or archive document records'),
  ('document.file.admin', 'document', 'file', 'admin', 'Manage document folders and enterprise retention')
ON CONFLICT (id) DO NOTHING;

-- Seed role grants
INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'ADMIN', 'document.file.read'),
  (gen_random_uuid(), 'ADMIN', 'document.file.upload'),
  (gen_random_uuid(), 'ADMIN', 'document.file.delete'),
  (gen_random_uuid(), 'ADMIN', 'document.file.admin'),
  (gen_random_uuid(), 'MANAGEMENT', 'document.file.read'),
  (gen_random_uuid(), 'MANAGEMENT', 'document.file.upload'),
  (gen_random_uuid(), 'MANAGEMENT', 'document.file.delete'),
  (gen_random_uuid(), 'SOURCING', 'document.file.read'),
  (gen_random_uuid(), 'SOURCING', 'document.file.upload'),
  (gen_random_uuid(), 'LOGISTICS', 'document.file.read'),
  (gen_random_uuid(), 'LOGISTICS', 'document.file.upload'),
  (gen_random_uuid(), 'BD', 'document.file.read'),
  (gen_random_uuid(), 'BD', 'document.file.upload'),
  (gen_random_uuid(), 'FINANCE', 'document.file.read'),
  (gen_random_uuid(), 'FINANCE', 'document.file.upload')
ON CONFLICT (role, permission_id) DO NOTHING;

-- Seed default root folders
INSERT INTO document_folders (id, name, parent_id, department_scope, created_by) VALUES
  ('10000000-0000-4000-8000-000000000001', 'Customers', NULL, 'GLOBAL', 'system'),
  ('10000000-0000-4000-8000-000000000002', 'Suppliers', NULL, 'GLOBAL', 'system'),
  ('10000000-0000-4000-8000-000000000003', 'Shipments & Freight', NULL, 'LOGISTICS', 'system'),
  ('10000000-0000-4000-8000-000000000004', 'Supplier Compliance & COA', NULL, 'SOURCING', 'system'),
  ('10000000-0000-4000-8000-000000000005', 'Quotations & Commercial Documents', NULL, 'GLOBAL', 'system')
ON CONFLICT (id) DO NOTHING;
