-- WorkShop AI
-- 008_provider_profile_extensions.sql
--
-- Adapted from Member 3's Turkey-localised Provider Data Model V2.0 proposal.
-- Adds additive structures for:
--   1) provider public profile image
--   2) Turkey-native provider commercial identity (non_merchant / esnaf / tacir)
--   3) provider credentials/certificates
--   4) provider portfolio
--
-- Internal identifiers stay ASCII snake_case and Turkish labels live in UI
-- reference data. This matters beyond style: Turkish lowercases 'I' to dotless
-- 'i', so a stored value carrying Turkish characters can break any
-- case-insensitive comparison.
--
-- Changes made to the original proposal during review:
--   - BEGIN/COMMIT removed. The migration runner already wraps each file in its
--     own transaction; a nested COMMIT ends the outer transaction early, which
--     would leave the schema_migrations record written outside it.
--   - The NVI address columns on `locations` are deferred. That table is shared
--     by service_requests, bookings and provider_service_areas, the columns
--     would be null for every non-TR row, and there is no NVI data source in
--     this phase. The design stays in the target data model document and will
--     be revisited once the Week 5 distance-search approach is settled.
--   - `users.phone_verified_at` is deferred pending the database owner's
--     agreement, since `users` is the shared identity table.
--   - updated_at triggers added for the three new mutable tables, reusing
--     set_updated_at() from 001_foundation.sql as every other table does.

-- ---------------------------------------------------------------------------
-- 1. Provider public profile image
-- ---------------------------------------------------------------------------
ALTER TABLE providers
    ADD COLUMN profile_image_storage_key TEXT NULL;

-- ---------------------------------------------------------------------------
-- 2. Private provider commercial identity
--
-- Held outside the public `providers` table because these fields carry
-- regulated business identifiers. Requirements differ by provider type, so
-- nothing here is NOT NULL: the conditional policy belongs in the verification
-- service rather than the schema.
--   esnaf         -> trade identifier + KEP + tax number + registered address
--   tacir         -> trade identifier + KEP + MERSIS + registered address
--   non_merchant  -> legal name + residence province + verified phone
-- ---------------------------------------------------------------------------
CREATE TABLE provider_business_details (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL UNIQUE REFERENCES providers(id) ON DELETE CASCADE,
    entity_type VARCHAR(20) NOT NULL DEFAULT 'individual',
    commercial_status VARCHAR(20) NOT NULL DEFAULT 'non_merchant',
    legal_name VARCHAR(200) NULL,
    trade_name VARCHAR(200) NULL,
    registered_brand_name VARCHAR(200) NULL,
    tax_office VARCHAR(160) NULL,
    tax_number VARCHAR(32) NULL,
    mersis_number CHAR(16) NULL,
    kep_address VARCHAR(320) NULL,
    registered_location_id UUID NULL REFERENCES locations(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT provider_business_entity_type_check
        CHECK (entity_type IN ('individual', 'legal_entity')),
    CONSTRAINT provider_business_commercial_status_check
        CHECK (commercial_status IN ('non_merchant', 'esnaf', 'tacir')),
    CONSTRAINT provider_business_mersis_format_check
        CHECK (mersis_number IS NULL OR mersis_number ~ '^[0-9]{16}$'),
    CONSTRAINT provider_business_kep_nonempty_check
        CHECK (kep_address IS NULL OR btrim(kep_address) <> ''),
    CONSTRAINT provider_business_tax_number_nonempty_check
        CHECK (tax_number IS NULL OR btrim(tax_number) <> '')
);

CREATE INDEX idx_provider_business_commercial_status
    ON provider_business_details(commercial_status);

CREATE INDEX idx_provider_business_registered_location
    ON provider_business_details(registered_location_id)
    WHERE registered_location_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Provider credentials and certificates
--
-- document_storage_key holds a storage key rather than a public URL, so the
-- storage backend can change without a data migration and documents are only
-- ever served through an authenticated endpoint. credential_number and
-- document_storage_key must stay out of public provider responses.
--
-- Suggested credential_type_code values, with their Turkish UI labels:
--   identity                     -> Kimlik
--   permit                       -> Izin
--   operating_licence            -> Ruhsat
--   professional_licence         -> Lisans
--   driving_licence              -> Ehliyet
--   diploma                      -> Diploma
--   service_authorisation        -> Servis Yetki Belgesi
--   trade_registry_document      -> Ticaret Sicil Belgesi
--   chamber_registration         -> Oda Kaydi
--   myk_vocational_qualification -> MYK Mesleki Yeterlilik Belgesi
--   reference                    -> Referans
--   other                        -> Diger
-- ---------------------------------------------------------------------------
CREATE TABLE provider_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    category_id UUID NULL REFERENCES categories(id) ON DELETE SET NULL,
    credential_type_code VARCHAR(64) NOT NULL,
    credential_name VARCHAR(160) NULL,
    issuer VARCHAR(160) NULL,
    credential_number TEXT NULL,
    document_storage_key TEXT NOT NULL,
    issue_date DATE NULL,
    expiry_date DATE NULL,
    verification_status VARCHAR(20) NOT NULL DEFAULT 'pending',
    verified_at TIMESTAMPTZ NULL,
    rejection_reason TEXT NULL,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    original_filename TEXT NULL,
    mime_type VARCHAR(100) NULL,
    size_bytes BIGINT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT provider_credentials_type_nonempty
        CHECK (btrim(credential_type_code) <> ''),
    CONSTRAINT provider_credentials_document_nonempty
        CHECK (btrim(document_storage_key) <> ''),
    CONSTRAINT provider_credentials_status_check
        CHECK (verification_status IN ('pending', 'verified', 'rejected', 'expired')),
    CONSTRAINT provider_credentials_dates_check
        CHECK (expiry_date IS NULL OR issue_date IS NULL OR expiry_date >= issue_date),
    CONSTRAINT provider_credentials_size_bytes_check
        CHECK (size_bytes IS NULL OR size_bytes > 0),
    CONSTRAINT provider_credentials_verified_at_check
        CHECK (
            (verification_status = 'verified' AND verified_at IS NOT NULL)
            OR verification_status <> 'verified'
        )
);

CREATE INDEX idx_provider_credentials_provider_status
    ON provider_credentials(provider_id, verification_status);

CREATE INDEX idx_provider_credentials_category
    ON provider_credentials(category_id)
    WHERE category_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Provider portfolio
-- ---------------------------------------------------------------------------
CREATE TABLE provider_portfolio_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    service_id UUID NULL REFERENCES services(id) ON DELETE SET NULL,
    media_type VARCHAR(20) NOT NULL DEFAULT 'image',
    media_storage_key TEXT NOT NULL,
    thumbnail_storage_key TEXT NULL,
    caption TEXT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_public BOOLEAN NOT NULL DEFAULT TRUE,
    original_filename TEXT NULL,
    mime_type VARCHAR(100) NULL,
    size_bytes BIGINT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT provider_portfolio_media_type_check
        CHECK (media_type IN ('image', 'video')),
    CONSTRAINT provider_portfolio_media_key_nonempty
        CHECK (btrim(media_storage_key) <> ''),
    CONSTRAINT provider_portfolio_sort_order_check
        CHECK (sort_order >= 0),
    CONSTRAINT provider_portfolio_size_bytes_check
        CHECK (size_bytes IS NULL OR size_bytes > 0)
);

CREATE INDEX idx_provider_portfolio_provider_public_sort
    ON provider_portfolio_items(provider_id, is_public, sort_order, created_at DESC);

CREATE INDEX idx_provider_portfolio_service
    ON provider_portfolio_items(service_id)
    WHERE service_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 5. Timestamp triggers
--
-- Without these the updated_at columns above would only ever hold their
-- insert-time default and never change on UPDATE.
-- ---------------------------------------------------------------------------
CREATE TRIGGER provider_business_details_set_updated_at
    BEFORE UPDATE ON provider_business_details
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER provider_credentials_set_updated_at
    BEFORE UPDATE ON provider_credentials
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER provider_portfolio_items_set_updated_at
    BEFORE UPDATE ON provider_portfolio_items
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();