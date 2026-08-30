-- WorkShop AI
-- Member 3 Provider Data Model extension proposal
-- IMPORTANT: PROPOSAL ONLY. This file has NOT been applied to the group's tested Database V1.
-- Review with the database/backend owner before assigning a migration number or merging.
-- It intentionally adds only clear client-required provider profile gaps:
--   1) profile image reference
--   2) provider credentials/certificates
--   3) provider portfolio items
-- It does NOT change pricing semantics or verification workflow rules.

BEGIN;

ALTER TABLE providers
    ADD COLUMN IF NOT EXISTS profile_image_url TEXT;

CREATE TABLE IF NOT EXISTS provider_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    category_id UUID NULL REFERENCES categories(id) ON DELETE SET NULL,
    credential_type VARCHAR(50) NOT NULL,
    credential_name VARCHAR(160) NULL,
    issuer VARCHAR(160) NULL,
    credential_number TEXT NULL,
    document_url TEXT NOT NULL,
    issue_date DATE NULL,
    expiry_date DATE NULL,
    verification_status VARCHAR(20) NOT NULL DEFAULT 'pending',
    verified_at TIMESTAMPTZ NULL,
    rejection_reason TEXT NULL,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT provider_credentials_type_nonempty
        CHECK (btrim(credential_type) <> ''),
    CONSTRAINT provider_credentials_document_nonempty
        CHECK (btrim(document_url) <> ''),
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

CREATE TABLE IF NOT EXISTS provider_portfolio_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    service_id UUID NULL REFERENCES services(id) ON DELETE SET NULL,
    media_type VARCHAR(20) NOT NULL DEFAULT 'image',
    media_url TEXT NOT NULL,
    thumbnail_url TEXT NULL,
    caption TEXT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_public BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT provider_portfolio_media_type_check
        CHECK (media_type IN ('image', 'video')),
    CONSTRAINT provider_portfolio_media_url_nonempty
        CHECK (btrim(media_url) <> ''),
    CONSTRAINT provider_portfolio_sort_order_check
        CHECK (sort_order >= 0)
);

CREATE INDEX IF NOT EXISTS idx_provider_portfolio_provider_public_sort
    ON provider_portfolio_items(provider_id, is_public, sort_order, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_provider_portfolio_service
    ON provider_portfolio_items(service_id)
    WHERE service_id IS NOT NULL;

COMMIT;

-- Integration notes for backend owner:
-- 1. Reuse the repository's existing updated_at trigger function for the two new mutable tables.
-- 2. Add Zod validators and owner/admin RBAC for credential and portfolio endpoints.
-- 3. Keep credential_number, document_url and rejection_reason out of public provider responses.
-- 4. Verification workflow policy belongs to the verification-workflow owner.
-- 5. Do not add pricing_type until the team confirms whether service prices are fixed,
--    starting-from, hourly, or quote-only in the MVP.
