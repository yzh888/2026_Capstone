-- Sensitive-field encryption.
--
-- tax_number and mersis_number are now written by the application as
-- AES-256-GCM ciphertext (see src/utils/field-encryption.js). Ciphertext is
-- longer than the plaintext and is not digits-only, so both columns become
-- TEXT and the MERSIS digit-format checks move to the request validators,
-- which already enforce /^[0-9]{16}$/ before encryption.
--
-- The non-empty checks on tax_number stay: ciphertext is never empty.
-- provider_credentials.credential_number and locations.address are already
-- TEXT and need no schema change.
--
-- Existing plaintext rows remain readable. Run
-- scripts/encrypt-existing-sensitive-fields.js once to encrypt them.

ALTER TABLE provider_business_details
  DROP CONSTRAINT provider_business_mersis_format_check;

ALTER TABLE provider_business_details
  ALTER COLUMN tax_number TYPE TEXT,
  ALTER COLUMN mersis_number TYPE TEXT USING mersis_number::TEXT;

ALTER TABLE provider_verification_snapshots
  DROP CONSTRAINT provider_verification_snapshots_mersis_check;

ALTER TABLE provider_verification_snapshots
  ALTER COLUMN tax_number TYPE TEXT,
  ALTER COLUMN mersis_number TYPE TEXT USING mersis_number::TEXT;

COMMENT ON COLUMN provider_business_details.tax_number IS
  'Encrypted by the application (enc:v1:...). Legacy rows may still hold plaintext until backfilled.';
COMMENT ON COLUMN provider_business_details.mersis_number IS
  'Encrypted by the application (enc:v1:...). Legacy rows may still hold plaintext until backfilled.';
COMMENT ON COLUMN provider_verification_snapshots.tax_number IS
  'Copied ciphertext from provider_business_details; bound to the provider ID.';
COMMENT ON COLUMN provider_verification_snapshots.mersis_number IS
  'Copied ciphertext from provider_business_details; bound to the provider ID.';
COMMENT ON COLUMN provider_credentials.credential_number IS
  'Encrypted by the application (enc:v1:...). Legacy rows may still hold plaintext until backfilled.';
COMMENT ON COLUMN locations.address IS
  'Plain text for public locations. Encrypted by the application (enc:v1:...) for private customer locations.';
