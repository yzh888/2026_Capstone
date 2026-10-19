CREATE TABLE provider_verification_snapshots (
  submission_id UUID PRIMARY KEY,

  business_name VARCHAR(160) NOT NULL,
  profile_description TEXT,
  experience_years SMALLINT NOT NULL,

  entity_type VARCHAR(20) NOT NULL,
  commercial_status VARCHAR(20) NOT NULL,
  legal_name VARCHAR(200) NOT NULL,
  trade_name VARCHAR(200),
  registered_brand_name VARCHAR(200),
  tax_office VARCHAR(160),
  tax_number VARCHAR(32),
  mersis_number CHAR(16),
  kep_address VARCHAR(320),
  registered_location_id UUID NOT NULL,

  business_details_created_at TIMESTAMPTZ NOT NULL,
  business_details_updated_at TIMESTAMPTZ NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT provider_verification_snapshots_submission_fk
    FOREIGN KEY (submission_id)
    REFERENCES provider_verification_submissions (id)
    ON DELETE RESTRICT,

  CONSTRAINT provider_verification_snapshots_location_fk
    FOREIGN KEY (registered_location_id)
    REFERENCES locations (id)
    ON DELETE RESTRICT,

  CONSTRAINT provider_verification_snapshots_business_name_check
    CHECK (BTRIM(business_name) <> ''),

  CONSTRAINT provider_verification_snapshots_experience_check
    CHECK (experience_years BETWEEN 0 AND 100),

  CONSTRAINT provider_verification_snapshots_entity_type_check
    CHECK (entity_type IN ('individual', 'legal_entity')),

  CONSTRAINT provider_verification_snapshots_commercial_status_check
    CHECK (commercial_status IN ('non_merchant', 'esnaf', 'tacir')),

  CONSTRAINT provider_verification_snapshots_legal_name_check
    CHECK (BTRIM(legal_name) <> ''),

  CONSTRAINT provider_verification_snapshots_mersis_check
    CHECK (mersis_number IS NULL OR mersis_number ~ '^[0-9]{16}$'),

  CONSTRAINT provider_verification_snapshots_kep_check
    CHECK (kep_address IS NULL OR BTRIM(kep_address) <> ''),

  CONSTRAINT provider_verification_snapshots_tax_number_check
    CHECK (tax_number IS NULL OR BTRIM(tax_number) <> '')
);

CREATE INDEX provider_verification_snapshots_location_idx
  ON provider_verification_snapshots (registered_location_id);