

CREATE TABLE partner_import_batches (
    id uuid PRIMARY KEY,
    file_name varchar(255) NOT NULL,
    file_checksum varchar(64) NOT NULL,
    file_size_bytes bigint NOT NULL,
    total_sheets int NOT NULL DEFAULT 0,
    total_rows int NOT NULL DEFAULT 0,
    processed_rows int NOT NULL DEFAULT 0,
    valid_rows int NOT NULL DEFAULT 0,
    flagged_rows int NOT NULL DEFAULT 0,
    rejected_rows int NOT NULL DEFAULT 0,
    status varchar(24) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PARSING', 'STAGED', 'NORMALIZING', 'COMPLETED', 'FAILED', 'CANCELLED')),
    uploaded_by varchar(80) NOT NULL,
    error_message text,
    started_at timestamptz,
    completed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_partner_import_batches_status ON partner_import_batches(status, created_at DESC);
CREATE INDEX idx_partner_import_batches_checksum ON partner_import_batches(file_checksum);

CREATE TABLE logistics_partners (
    id uuid PRIMARY KEY,
    reference varchar(32) NOT NULL UNIQUE,
    company_name varchar(200) NOT NULL,
    company_name_normalized varchar(200) NOT NULL,
    country_code char(2),
    country_name varchar(100),
    source_region varchar(60),
    city varchar(120),
    website varchar(240),
    primary_phone varchar(60),
    primary_email varchar(240),
    verification_status varchar(24) NOT NULL DEFAULT 'UNVERIFIED'
        CHECK (verification_status IN ('UNVERIFIED', 'CONTACTED', 'VETTED', 'REPUTABLE_PARTNER', 'REJECTED', 'INACTIVE')),
    outreach_status varchar(24) NOT NULL DEFAULT 'DO_NOT_CONTACT'
        CHECK (outreach_status IN ('DO_NOT_CONTACT', 'ELIGIBLE_FOR_OUTREACH', 'CONTACTED', 'OPTED_OUT')),
    business_entity_id uuid REFERENCES business_entities(id),
    internal_notes text,
    total_source_occurrences int NOT NULL DEFAULT 1,
    confidence_score numeric(5,2) NOT NULL DEFAULT 50.00,
    created_by varchar(80) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_partners_name_norm ON logistics_partners(lower(company_name_normalized));
CREATE INDEX idx_partners_country_status ON logistics_partners(country_code, verification_status);
CREATE INDEX idx_partners_region ON logistics_partners(source_region);

CREATE TABLE partner_import_source_rows (
    id uuid PRIMARY KEY,
    batch_id uuid NOT NULL REFERENCES partner_import_batches(id) ON DELETE CASCADE,
    file_name varchar(255) NOT NULL,
    sheet_name varchar(180) NOT NULL,
    row_number int NOT NULL,
    template_type varchar(40) NOT NULL,
    source_hash varchar(64) NOT NULL,
    company_raw text,
    country_raw text,
    city_raw text,
    contact_person_raw text,
    role_raw text,
    email_raw text,
    phone_raw text,
    channel_raw text,
    directory_raw text,
    strengths_raw text,
    routes_raw text,
    raw_headers jsonb NOT NULL DEFAULT '[]'::jsonb,
    raw_values jsonb NOT NULL DEFAULT '[]'::jsonb,
    unmapped_data jsonb NOT NULL DEFAULT '{}'::jsonb,
    validation_status varchar(20) NOT NULL DEFAULT 'PENDING'
        CHECK (validation_status IN ('PENDING', 'VALID', 'FLAGGED', 'REJECTED')),
    validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
    normalized_partner_id uuid REFERENCES logistics_partners(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_batch_sheet_row UNIQUE (batch_id, sheet_name, row_number)
);
CREATE INDEX idx_import_rows_batch ON partner_import_source_rows(batch_id, row_number);
CREATE INDEX idx_import_rows_status ON partner_import_source_rows(validation_status);
CREATE INDEX idx_import_rows_partner ON partner_import_source_rows(normalized_partner_id);

CREATE TABLE partner_contacts (
    id uuid PRIMARY KEY,
    partner_id uuid NOT NULL REFERENCES logistics_partners(id) ON DELETE CASCADE,
    full_name varchar(160) NOT NULL,
    position_title varchar(120),
    email varchar(240),
    phone varchar(60),
    communication_channel varchar(40),
    channel_details varchar(120),
    is_primary boolean NOT NULL DEFAULT false,
    consent_status varchar(20) NOT NULL DEFAULT 'UNKNOWN'
        CHECK (consent_status IN ('UNKNOWN', 'OPT_IN', 'OPT_OUT')),
    source_row_id uuid REFERENCES partner_import_source_rows(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_partner_contacts_partner ON partner_contacts(partner_id);
CREATE INDEX idx_partner_contacts_email ON partner_contacts(lower(email)) WHERE email IS NOT NULL;

CREATE TABLE partner_capabilities (
    id uuid PRIMARY KEY,
    partner_id uuid NOT NULL REFERENCES logistics_partners(id) ON DELETE CASCADE,
    capability_type varchar(40) NOT NULL,
    description text,
    dg_classes varchar(100),
    warehouse_sqm numeric(10,2),
    truck_fleet_count int,
    source_row_id uuid REFERENCES partner_import_source_rows(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_partner_capability UNIQUE (partner_id, capability_type)
);
CREATE INDEX idx_partner_capabilities_partner ON partner_capabilities(partner_id);
CREATE INDEX idx_partner_capabilities_type ON partner_capabilities(capability_type);

CREATE TABLE partner_freight_routes (
    id uuid PRIMARY KEY,
    partner_id uuid NOT NULL REFERENCES logistics_partners(id) ON DELETE CASCADE,
    origin_raw varchar(120) NOT NULL,
    origin_code varchar(10),
    destination_raw varchar(120) NOT NULL,
    destination_code varchar(10),
    transport_mode varchar(20) DEFAULT 'MULTIMODAL'
        CHECK (transport_mode IN ('AIR', 'SEA_FCL', 'SEA_LCL', 'RAIL', 'ROAD', 'MULTIMODAL')),
    transit_days int,
    carrier_details varchar(160),
    source_row_id uuid REFERENCES partner_import_source_rows(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_partner_routes_partner ON partner_freight_routes(partner_id);
CREATE INDEX idx_partner_routes_dest ON partner_freight_routes(destination_code);

CREATE TABLE partner_network_directories (
    id uuid PRIMARY KEY,
    partner_id uuid NOT NULL REFERENCES logistics_partners(id) ON DELETE CASCADE,
    directory_name varchar(120) NOT NULL,
    member_id varchar(80),
    tier varchar(40),
    source_row_id uuid REFERENCES partner_import_source_rows(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_partner_directory UNIQUE (partner_id, directory_name)
);
CREATE INDEX idx_partner_directories_partner ON partner_network_directories(partner_id);

CREATE TABLE partner_duplicate_reviews (
    id uuid PRIMARY KEY,
    target_partner_id uuid NOT NULL REFERENCES logistics_partners(id) ON DELETE CASCADE,
    candidate_partner_id uuid REFERENCES logistics_partners(id) ON DELETE CASCADE,
    source_row_id uuid REFERENCES partner_import_source_rows(id) ON DELETE SET NULL,
    similarity_score numeric(5,2) NOT NULL,
    match_reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
    status varchar(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'MERGED', 'SEPARATE_CONFIRMED', 'DISMISSED')),
    reviewed_by varchar(80),
    decision_notes text,
    decision_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_duplicate_reviews_status ON partner_duplicate_reviews(status);
CREATE INDEX idx_duplicate_reviews_target ON partner_duplicate_reviews(target_partner_id);

CREATE TABLE partner_import_audit_history (
    id uuid PRIMARY KEY,
    batch_id uuid REFERENCES partner_import_batches(id) ON DELETE SET NULL,
    partner_id uuid REFERENCES logistics_partners(id) ON DELETE SET NULL,
    action varchar(50) NOT NULL,
    actor varchar(80) NOT NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_partner_audit_created ON partner_import_audit_history(created_at DESC);

INSERT INTO permission_definitions (id, domain, resource, action, description) VALUES
    ('partner.intelligence.read', 'partner', 'intelligence', 'read', 'View global logistics partner directory, profiles, and trade routes'),
    ('partner.intelligence.import', 'partner', 'intelligence', 'import', 'Upload and execute asynchronous Excel partner workbooks import'),
    ('partner.intelligence.review', 'partner', 'intelligence', 'review', 'Review duplicate candidate proposals, approve merges, and verify partners')
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_permission_grants (id, role, permission_id) VALUES
    (gen_random_uuid(), 'ADMIN', 'partner.intelligence.read'),
    (gen_random_uuid(), 'ADMIN', 'partner.intelligence.import'),
    (gen_random_uuid(), 'ADMIN', 'partner.intelligence.review'),
    (gen_random_uuid(), 'MANAGEMENT', 'partner.intelligence.read'),
    (gen_random_uuid(), 'MANAGEMENT', 'partner.intelligence.import'),
    (gen_random_uuid(), 'MANAGEMENT', 'partner.intelligence.review'),
    (gen_random_uuid(), 'BD', 'partner.intelligence.read'),
    (gen_random_uuid(), 'SOURCING', 'partner.intelligence.read'),
    (gen_random_uuid(), 'LOGISTICS', 'partner.intelligence.read')
ON CONFLICT (role, permission_id) DO NOTHING;
