

CREATE INDEX IF NOT EXISTS idx_logistics_partners_entity
    ON logistics_partners(business_entity_id)
    WHERE business_entity_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_logistics_partners_search
    ON logistics_partners(country_code, verification_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_partner_freight_routes_search
    ON partner_freight_routes(partner_id, transport_mode);

CREATE INDEX IF NOT EXISTS idx_partner_capabilities_type
    ON partner_capabilities(capability_type, partner_id);

CREATE INDEX IF NOT EXISTS idx_partner_contacts_partner_lookup
    ON partner_contacts(partner_id, is_primary DESC);

CREATE INDEX IF NOT EXISTS idx_partner_source_rows_provenance
    ON partner_import_source_rows(batch_id, sheet_name, row_number);

CREATE INDEX IF NOT EXISTS idx_partner_duplicate_reviews_pending
    ON partner_duplicate_reviews(status, similarity_score DESC)
    WHERE status = 'PENDING';

INSERT INTO permission_definitions (id, domain, resource, action, description)
VALUES (
    'partner.intelligence.link_entity',
    'partner',
    'intelligence',
    'link_entity',
    'Authorize promotion and linking of vetted partner into official corporate business entity registry'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO role_permission_grants (id, role, permission_id)
VALUES
    (gen_random_uuid(), 'ADMIN', 'partner.intelligence.link_entity'),
    (gen_random_uuid(), 'MANAGEMENT', 'partner.intelligence.link_entity')
ON CONFLICT ON CONSTRAINT uq_role_permission DO NOTHING;
