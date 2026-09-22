

CREATE TABLE permission_definitions (
  id varchar(64) PRIMARY KEY,
  domain varchar(32) NOT NULL,
  resource varchar(32) NOT NULL,
  action varchar(32) NOT NULL,
  description varchar(255) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE role_permission_grants (
  id uuid PRIMARY KEY,
  role varchar(30) NOT NULL,
  permission_id varchar(64) NOT NULL REFERENCES permission_definitions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_role_permission UNIQUE (role, permission_id)
);
CREATE INDEX idx_role_permission_grants_role ON role_permission_grants(role);

CREATE TABLE user_permission_overrides (
  id uuid PRIMARY KEY,
  staff_id uuid NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  permission_id varchar(64) NOT NULL REFERENCES permission_definitions(id) ON DELETE CASCADE,
  grant_type varchar(10) NOT NULL CHECK (grant_type IN ('ALLOW', 'DENY')),
  granted_by varchar(80) NOT NULL,
  reason varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_permission UNIQUE (staff_id, permission_id)
);
CREATE INDEX idx_user_perm_overrides_staff ON user_permission_overrides(staff_id);

CREATE TABLE access_audit_events (
  id uuid PRIMARY KEY,
  actor varchar(80) NOT NULL,
  action varchar(60) NOT NULL,
  permission_id varchar(64),
  resource_type varchar(60),
  resource_id varchar(80),
  decision varchar(20) NOT NULL CHECK (decision IN ('ALLOWED', 'DENIED')),
  detail varchar(400),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_access_audit_events_created ON access_audit_events(created_at DESC);

INSERT INTO permission_definitions (id, domain, resource, action, description) VALUES
  ('crm.customer.read', 'crm', 'customer', 'read', 'View customer master records and directory'),
  ('crm.customer.create', 'crm', 'customer', 'create', 'Create new customer records'),
  ('crm.customer.update', 'crm', 'customer', 'update', 'Modify existing customer details'),
  ('trading.rfq.read', 'trading', 'rfq', 'read', 'View request for quotations and lines'),
  ('trading.rfq.create', 'trading', 'rfq', 'create', 'Create new RFQs'),
  ('trading.quote.approve', 'trading', 'quote', 'approve', 'Independent approval of commercial quotations'),
  ('sourcing.supplier.read', 'sourcing', 'supplier', 'read', 'View supplier records and catalog'),
  ('sourcing.supplier.create', 'sourcing', 'supplier', 'create', 'Create supplier profiles'),
  ('logistics.shipment.read', 'logistics', 'shipment', 'read', 'View shipments and tracking milestones'),
  ('logistics.shipment.update', 'logistics', 'shipment', 'update', 'Update shipment status and documentation'),
  ('finance.invoice.read', 'finance', 'invoice', 'read', 'View accounts receivable and payable invoices'),
  ('security.permission.read', 'security', 'permission', 'read', 'View user permissions and role grants'),
  ('security.permission.grant', 'security', 'permission', 'grant', 'Manage role and user permission overrides');

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'ADMIN', 'crm.customer.read'),
  (gen_random_uuid(), 'ADMIN', 'crm.customer.create'),
  (gen_random_uuid(), 'ADMIN', 'crm.customer.update'),
  (gen_random_uuid(), 'ADMIN', 'trading.rfq.read'),
  (gen_random_uuid(), 'ADMIN', 'trading.rfq.create'),
  (gen_random_uuid(), 'ADMIN', 'trading.quote.approve'),
  (gen_random_uuid(), 'ADMIN', 'sourcing.supplier.read'),
  (gen_random_uuid(), 'ADMIN', 'sourcing.supplier.create'),
  (gen_random_uuid(), 'ADMIN', 'logistics.shipment.read'),
  (gen_random_uuid(), 'ADMIN', 'logistics.shipment.update'),
  (gen_random_uuid(), 'ADMIN', 'finance.invoice.read'),
  (gen_random_uuid(), 'ADMIN', 'security.permission.read'),
  (gen_random_uuid(), 'ADMIN', 'security.permission.grant');

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'MANAGEMENT', 'crm.customer.read'),
  (gen_random_uuid(), 'MANAGEMENT', 'crm.customer.create'),
  (gen_random_uuid(), 'MANAGEMENT', 'crm.customer.update'),
  (gen_random_uuid(), 'MANAGEMENT', 'trading.rfq.read'),
  (gen_random_uuid(), 'MANAGEMENT', 'trading.rfq.create'),
  (gen_random_uuid(), 'MANAGEMENT', 'trading.quote.approve'),
  (gen_random_uuid(), 'MANAGEMENT', 'sourcing.supplier.read'),
  (gen_random_uuid(), 'MANAGEMENT', 'sourcing.supplier.create'),
  (gen_random_uuid(), 'MANAGEMENT', 'logistics.shipment.read'),
  (gen_random_uuid(), 'MANAGEMENT', 'finance.invoice.read'),
  (gen_random_uuid(), 'MANAGEMENT', 'security.permission.read');

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'BD', 'crm.customer.read'),
  (gen_random_uuid(), 'BD', 'crm.customer.create'),
  (gen_random_uuid(), 'BD', 'crm.customer.update'),
  (gen_random_uuid(), 'BD', 'trading.rfq.read'),
  (gen_random_uuid(), 'BD', 'trading.rfq.create'),
  (gen_random_uuid(), 'BD', 'sourcing.supplier.read');

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'SOURCING', 'crm.customer.read'),
  (gen_random_uuid(), 'SOURCING', 'sourcing.supplier.read'),
  (gen_random_uuid(), 'SOURCING', 'sourcing.supplier.create'),
  (gen_random_uuid(), 'SOURCING', 'trading.rfq.read'),
  (gen_random_uuid(), 'SOURCING', 'logistics.shipment.read');

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'LOGISTICS', 'logistics.shipment.read'),
  (gen_random_uuid(), 'LOGISTICS', 'logistics.shipment.update'),
  (gen_random_uuid(), 'LOGISTICS', 'crm.customer.read');

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'FINANCE', 'finance.invoice.read'),
  (gen_random_uuid(), 'FINANCE', 'crm.customer.read'),
  (gen_random_uuid(), 'FINANCE', 'sourcing.supplier.read');
