-- WorkShop AI
-- Member 3 Turkey-localised Provider Data Model V2.0
-- IMPORTANT: PROPOSAL ONLY. NOT applied to the group's tested Database V1.
-- The backend/database owner must review and convert this into the repository's next real migration.
--
-- V2.0 adds additive structures for:
--   1) provider public profile image
--   2) verified phone state
--   3) Turkey-native provider commercial identity (non_merchant / esnaf / tacir)
--   4) Turkey-native/NVI-aligned address components
--   5) provider credentials/certificates
--   6) provider portfolio
--
-- Internal identifiers remain ASCII snake_case. Turkish labels belong in UI/reference data.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Account / provider additions
-- ---------------------------------------------------------------------------
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ NULL;

ALTER TABLE providers
    ADD COLUMN IF NOT EXISTS profile_image_url TEXT NULL;

-- ---------------------------------------------------------------------------
-- 2. Turkey-native address components
-- Existing mapping for TR records:
--   locations.city     -> İl
--   locations.district -> İlçe
-- Existing free-form address remains for backwards compatibility.
-- ---------------------------------------------------------------------------
ALTER TABLE locations
    ADD COLUMN IF NOT EXISTS neighborhood VARCHAR(160) NULL,
    ADD COLUMN IF NOT EXISTS village_or_town VARCHAR(160) NULL,
    ADD COLUMN IF NOT EXISTS thoroughfare_type VARCHAR(24) NULL,
    ADD COLUMN IF NOT EXISTS thoroughfare_name VARCHAR(200) NULL,
    ADD COLUMN IF NOT EXISTS site_name VARCHAR(160) NULL,
    ADD COLUMN IF NOT EXISTS block_name VARCHAR(80) NULL,
    ADD COLUMN IF NOT EXISTS building_no VARCHAR(32) NULL,
    ADD COLUMN IF NOT EXISTS unit_no VARCHAR(32) NULL,
    ADD COLUMN IF NOT EXISTS postal_code CHAR(5) NULL,
    ADD COLUMN IF NOT EXISTS address_no VARCHAR(32) NULL;

-- Keep the enum-like values ASCII-safe; UI can render Turkish labels.
ALTER TABLE locations
    DROP CONSTRAINT IF EXISTS locations_thoroughfare_type_check;
ALTER TABLE locations
    ADD CONSTRAINT locations_thoroughfare_type_check
    CHECK (
        thoroughfare_type IS NULL OR
        thoroughfare_type IN ('square', 'boulevard', 'avenue', 'street', 'cluster_houses')
    );

ALTER TABLE locations
    DROP CONSTRAINT IF EXISTS locations_postal_code_check;
ALTER TABLE locations
    ADD CONSTRAINT locations_postal_code_check
    CHECK (postal_code IS NULL OR postal_code ~ '^[0-9]{5}$');

CREATE INDEX IF NOT EXISTS idx_locations_tr_discovery
    ON locations(country_code, city, district, neighborhood);

-- ---------------------------------------------------------------------------
-- 3. Private/restricted provider commercial identity
-- Mirrors the data distinction needed to represent Turkish marketplace
-- onboarding. It intentionally stays outside the public providers table.
-- Final required-field policy belongs in service/verification logic.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS provider_business_details (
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

CREATE INDEX IF NOT EXISTS idx_provider_business_commercial_status
    ON provider_business_details(commercial_status);

CREATE INDEX IF NOT EXISTS idx_provider_business_registered_location
    ON provider_business_details(registered_location_id)
    WHERE registered_location_id IS NOT NULL;

-- NOTE: Do NOT make KEP/tax/MERSIS universally NOT NULL at DB level here.
-- Current Turkish marketplace practice distinguishes provider types, and final
-- conditional requirements should be implemented/reviewed in verification policy.
-- Example service-layer policy:
--   esnaf  -> business/trade/brand identifier + KEP + tax number + registered address
--   tacir  -> business/trade/brand identifier + KEP + MERSIS + registered address
--   non_merchant -> legal name + residence province/address + verified phone

-- ---------------------------------------------------------------------------
-- 4. Provider credentials / certificates
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS provider_credentials (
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
    CONSTRAINT provider_credentials_verified_at_check
        CHECK (
            (verification_status = 'verified' AND verified_at IS NOT NULL)
            OR verification_status <> 'verified'
        )
);

CREATE INDEX IF NOT EXISTS idx_provider_credentials_provider_status
    ON provider_credentials(provider_id, verification_status);

CREATE INDEX IF NOT EXISTS idx_provider_credentials_category
    ON provider_credentials(category_id)
    WHERE category_id IS NOT NULL;

-- Suggested ASCII credential_type_code values (UI labels are Turkish):
-- identity                   -> Kimlik
-- permit                     -> İzin
-- operating_licence          -> Ruhsat
-- professional_licence       -> Lisans
-- driving_licence            -> Ehliyet
-- diploma                    -> Diploma
-- service_authorisation      -> Servis Yetki Belgesi
-- trade_registry_document    -> Ticaret Sicil Belgesi
-- chamber_registration       -> Oda Kaydı
-- myk_vocational_qualification -> MYK Mesleki Yeterlilik Belgesi
-- reference                  -> Referans
-- other                      -> Diğer

-- ---------------------------------------------------------------------------
-- 5. Provider portfolio
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS provider_portfolio_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    service_id UUID NULL REFERENCES services(id) ON DELETE SET NULL,
    media_type VARCHAR(20) NOT NULL DEFAULT 'image',
    media_storage_key TEXT NOT NULL,
    thumbnail_storage_key TEXT NULL,
    caption TEXT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_public BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT provider_portfolio_media_type_check
        CHECK (media_type IN ('image', 'video')),
    CONSTRAINT provider_portfolio_media_key_nonempty
        CHECK (btrim(media_storage_key) <> ''),
    CONSTRAINT provider_portfolio_sort_order_check
        CHECK (sort_order >= 0)
);

CREATE INDEX IF NOT EXISTS idx_provider_portfolio_provider_public_sort
    ON provider_portfolio_items(provider_id, is_public, sort_order, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_provider_portfolio_service
    ON provider_portfolio_items(service_id)
    WHERE service_id IS NOT NULL;

COMMIT;

-- ---------------------------------------------------------------------------
-- Integration notes for backend/database owner
-- ---------------------------------------------------------------------------
-- 1. Reuse the repository's existing updated_at trigger function for new mutable tables.
-- 2. Add Zod validators, repositories, services, routes and owner/admin RBAC as appropriate.
-- 3. Keep provider_business_details out of public provider payloads by default.
-- 4. Keep tax_number, mersis_number, kep_address, exact registered address,
--    credential_number, document_storage_key and rejection_reason restricted.
-- 5. Do not expose building_no/unit_no for a provider's private residence by default.
-- 6. For public service-area discovery prefer city(Il) + district(Ilce) + neighborhood(Mahalle) + radius.
-- 7. Add Turkish UI labels through frontend/reference data, not SQL identifiers.
-- 8. This proposal does not change pricing semantics or force instant booking.
