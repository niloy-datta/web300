

INSERT INTO permission_definitions (id, domain, resource, action, description) VALUES
  ('trading.quote.read', 'trading', 'quote', 'read', 'View commercial quotation details and versions'),
  ('trading.document.download', 'trading', 'document', 'download', 'Download generated commercial quotation PDFs and proforma drafts');

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'ADMIN', 'trading.quote.read'),
  (gen_random_uuid(), 'ADMIN', 'trading.document.download');

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'MANAGEMENT', 'trading.quote.read'),
  (gen_random_uuid(), 'MANAGEMENT', 'trading.document.download');

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'BD', 'trading.quote.read'),
  (gen_random_uuid(), 'BD', 'trading.document.download');

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'SOURCING', 'trading.quote.read');

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
  (gen_random_uuid(), 'FINANCE', 'trading.quote.read');
