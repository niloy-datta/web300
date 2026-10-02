-- V35: Supplier update permission and IT security governance catalog enhancements
-- Additive, forward-only migration.

INSERT INTO permission_definitions (id, domain, resource, action, description) VALUES
  ('sourcing.supplier.update', 'sourcing', 'supplier', 'update', 'Modify existing supplier details')
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'ADMIN', 'sourcing.supplier.update'),
  (gen_random_uuid(), 'MANAGEMENT', 'sourcing.supplier.update'),
  (gen_random_uuid(), 'SOURCING', 'sourcing.supplier.update')
ON CONFLICT (role, permission_id) DO NOTHING;
