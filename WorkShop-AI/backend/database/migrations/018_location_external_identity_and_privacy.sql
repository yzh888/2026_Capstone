ALTER TABLE locations
  ADD COLUMN geocoding_provider VARCHAR(32),
  ADD COLUMN external_place_id TEXT,
  ADD COLUMN visibility VARCHAR(16) NOT NULL DEFAULT 'public',
  ADD COLUMN owner_user_id UUID;

ALTER TABLE locations
  ADD CONSTRAINT locations_geocoding_identity_pair_check
    CHECK (
      (geocoding_provider IS NULL) =
      (external_place_id IS NULL)
    ),

  ADD CONSTRAINT locations_geocoding_provider_format_check
    CHECK (
      geocoding_provider IS NULL
      OR (
        geocoding_provider = LOWER(BTRIM(geocoding_provider))
        AND geocoding_provider ~ '^[a-z0-9][a-z0-9_-]{0,31}$'
      )
    ),

  ADD CONSTRAINT locations_external_place_id_nonempty_check
    CHECK (
      external_place_id IS NULL
      OR (
        BTRIM(external_place_id) <> ''
        AND CHAR_LENGTH(external_place_id) <= 1000
      )
    ),

  ADD CONSTRAINT locations_visibility_check
    CHECK (visibility IN ('public', 'private')),

  ADD CONSTRAINT locations_visibility_owner_check
    CHECK (
      (
        visibility = 'public'
        AND owner_user_id IS NULL
      )
      OR
      (
        visibility = 'private'
        AND owner_user_id IS NOT NULL
      )
    ),

  ADD CONSTRAINT locations_owner_user_fk
    FOREIGN KEY (owner_user_id)
    REFERENCES users (id)
    ON DELETE RESTRICT;

CREATE UNIQUE INDEX locations_public_external_identity_unique
  ON locations (geocoding_provider, external_place_id)
  WHERE visibility = 'public'
    AND external_place_id IS NOT NULL;

CREATE UNIQUE INDEX locations_private_owner_external_identity_unique
  ON locations (
    owner_user_id,
    geocoding_provider,
    external_place_id
  )
  WHERE visibility = 'private'
    AND external_place_id IS NOT NULL;

CREATE INDEX locations_owner_visibility_idx
  ON locations (owner_user_id, visibility)
  WHERE owner_user_id IS NOT NULL;

COMMENT ON COLUMN locations.geocoding_provider IS
  'External geocoding provider, for example geoapify. Null for legacy or manually entered locations.';

COMMENT ON COLUMN locations.external_place_id IS
  'Opaque place identifier returned by the external geocoding provider.';

COMMENT ON COLUMN locations.visibility IS
  'Public locations may be used as shared marketplace geography. Private locations are customer-owned exact service addresses.';

COMMENT ON COLUMN locations.owner_user_id IS
  'Owner of a private location. Must be null for public locations.';