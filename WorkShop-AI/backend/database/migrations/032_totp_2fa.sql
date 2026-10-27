CREATE TABLE user_totp (
  user_id UUID PRIMARY KEY,
  secret_ciphertext BYTEA,
  secret_nonce BYTEA,
  secret_auth_tag BYTEA,
  secret_key_id VARCHAR(64),
  enabled_at TIMESTAMPTZ,
  last_accepted_step BIGINT,
  pending_secret_ciphertext BYTEA,
  pending_secret_nonce BYTEA,
  pending_secret_auth_tag BYTEA,
  pending_secret_key_id VARCHAR(64),
  pending_expires_at TIMESTAMPTZ,
  pending_failed_attempts SMALLINT NOT NULL DEFAULT 0,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT user_totp_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT user_totp_enabled_secret_check
    CHECK (
      (
        secret_ciphertext IS NULL AND secret_nonce IS NULL
        AND secret_auth_tag IS NULL AND secret_key_id IS NULL
        AND enabled_at IS NULL AND last_accepted_step IS NULL
      )
      OR
      (
        secret_ciphertext IS NOT NULL
        AND secret_nonce IS NOT NULL
        AND secret_auth_tag IS NOT NULL
        AND secret_key_id IS NOT NULL
        AND OCTET_LENGTH(secret_ciphertext) > 0
        AND OCTET_LENGTH(secret_nonce) = 12
        AND OCTET_LENGTH(secret_auth_tag) = 16
        AND BTRIM(secret_key_id) <> ''
        AND enabled_at IS NOT NULL
        AND last_accepted_step IS NOT NULL
        AND last_accepted_step >= 0
      )
    ),
  CONSTRAINT user_totp_pending_secret_check
    CHECK (
      (
        pending_secret_ciphertext IS NULL AND pending_secret_nonce IS NULL
        AND pending_secret_auth_tag IS NULL AND pending_secret_key_id IS NULL
        AND pending_expires_at IS NULL AND pending_failed_attempts = 0
      )
      OR
      (
        pending_secret_ciphertext IS NOT NULL
        AND pending_secret_nonce IS NOT NULL
        AND pending_secret_auth_tag IS NOT NULL
        AND pending_secret_key_id IS NOT NULL
        AND OCTET_LENGTH(pending_secret_ciphertext) > 0
        AND OCTET_LENGTH(pending_secret_nonce) = 12
        AND OCTET_LENGTH(pending_secret_auth_tag) = 16
        AND BTRIM(pending_secret_key_id) <> ''
        AND pending_expires_at IS NOT NULL
      )
    ),
  CONSTRAINT user_totp_one_secret_state_check
    CHECK (enabled_at IS NULL OR pending_secret_ciphertext IS NULL),
  CONSTRAINT user_totp_pending_attempts_check
    CHECK (pending_failed_attempts BETWEEN 0 AND 5),
  CONSTRAINT user_totp_failed_attempts_check
    CHECK (failed_attempts >= 0)
);

CREATE TRIGGER user_totp_set_updated_at
BEFORE UPDATE ON user_totp
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The client receives the random challenge value once. Only its SHA-256 hash
-- is stored. A Google subject is retained only to finish a verified first
-- factor, including an OAuth account link deferred until MFA succeeds.
CREATE TABLE mfa_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  token_hash CHAR(64) NOT NULL,
  purpose VARCHAR(20) NOT NULL,
  first_factor_provider VARCHAR(20) NOT NULL,
  provider_user_id VARCHAR(255),
  auth_version_at_issue INTEGER NOT NULL,
  attempts_remaining SMALLINT NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT mfa_challenges_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT mfa_challenges_token_hash_unique UNIQUE (token_hash),
  CONSTRAINT mfa_challenges_token_hash_format_check
    CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT mfa_challenges_purpose_check
    CHECK (purpose IN ('login', 'admin_enroll')),
  CONSTRAINT mfa_challenges_first_factor_check
    CHECK (
      (first_factor_provider = 'password' AND provider_user_id IS NULL)
      OR
      (
        first_factor_provider = 'google'
        AND provider_user_id IS NOT NULL
        AND BTRIM(provider_user_id) <> ''
      )
    ),
  CONSTRAINT mfa_challenges_auth_version_check
    CHECK (auth_version_at_issue >= 0),
  CONSTRAINT mfa_challenges_attempts_check
    CHECK (attempts_remaining BETWEEN 0 AND 5),
  CONSTRAINT mfa_challenges_expiry_check
    CHECK (expires_at > created_at)
);

CREATE INDEX idx_mfa_challenges_user_open
  ON mfa_challenges (user_id, expires_at)
  WHERE consumed_at IS NULL;

-- Recovery codes are high-entropy random values. Their plaintext is returned
-- only at creation; a code hash is marked used with a conditional UPDATE.
CREATE TABLE mfa_recovery_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  code_hash CHAR(64) NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT mfa_recovery_codes_user_fk
    FOREIGN KEY (user_id) REFERENCES user_totp (user_id) ON DELETE CASCADE,
  CONSTRAINT mfa_recovery_codes_user_hash_unique UNIQUE (user_id, code_hash),
  CONSTRAINT mfa_recovery_codes_hash_format_check
    CHECK (code_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX idx_mfa_recovery_codes_unused
  ON mfa_recovery_codes (user_id)
  WHERE used_at IS NULL;
