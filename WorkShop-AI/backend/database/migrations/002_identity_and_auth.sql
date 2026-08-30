CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(320) NOT NULL,
  phone VARCHAR(32),
  display_name VARCHAR(120) NOT NULL,
  account_status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_email_unique UNIQUE (email),
  CONSTRAINT users_phone_unique UNIQUE (phone),
  CONSTRAINT users_email_normalized_check
    CHECK (email = LOWER(BTRIM(email)) AND email <> ''),
  CONSTRAINT users_phone_nonempty_check
    CHECK (phone IS NULL OR BTRIM(phone) <> ''),
  CONSTRAINT users_display_name_nonempty_check
    CHECK (BTRIM(display_name) <> ''),
  CONSTRAINT users_account_status_check
    CHECK (account_status IN ('pending', 'active', 'suspended', 'closed'))
);

CREATE TABLE roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(50) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT roles_code_unique UNIQUE (code),
  CONSTRAINT roles_code_format_check
    CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  CONSTRAINT roles_name_nonempty_check
    CHECK (BTRIM(name) <> '')
);

CREATE TABLE user_roles (
  user_id UUID NOT NULL,
  role_id UUID NOT NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_roles_primary_key PRIMARY KEY (user_id, role_id),
  CONSTRAINT user_roles_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT user_roles_role_fk
    FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE
);

CREATE TABLE auth_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  provider VARCHAR(20) NOT NULL,
  provider_user_id VARCHAR(255),
  password_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT auth_accounts_user_provider_unique UNIQUE (user_id, provider),
  CONSTRAINT auth_accounts_external_identity_unique UNIQUE (provider, provider_user_id),
  CONSTRAINT auth_accounts_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT auth_accounts_provider_check
    CHECK (provider IN ('password', 'google', 'apple')),
  CONSTRAINT auth_accounts_credentials_check
    CHECK (
      (
        provider = 'password'
        AND password_hash IS NOT NULL
        AND password_hash LIKE '$argon2%'
        AND provider_user_id IS NULL
      )
      OR
      (
        provider IN ('google', 'apple')
        AND provider_user_id IS NOT NULL
        AND BTRIM(provider_user_id) <> ''
        AND password_hash IS NULL
      )
    )
);

CREATE TABLE refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_account_id UUID NOT NULL,
  token_hash TEXT NOT NULL,
  replaced_by_token_id UUID,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT refresh_tokens_token_hash_unique UNIQUE (token_hash),
  CONSTRAINT refresh_tokens_replacement_unique UNIQUE (replaced_by_token_id),
  CONSTRAINT refresh_tokens_auth_account_fk
    FOREIGN KEY (auth_account_id) REFERENCES auth_accounts (id) ON DELETE CASCADE,
  CONSTRAINT refresh_tokens_replacement_fk
    FOREIGN KEY (replaced_by_token_id) REFERENCES refresh_tokens (id) ON DELETE SET NULL,
  CONSTRAINT refresh_tokens_hash_nonempty_check
    CHECK (BTRIM(token_hash) <> ''),
  CONSTRAINT refresh_tokens_expiry_check
    CHECK (expires_at > created_at),
  CONSTRAINT refresh_tokens_revocation_check
    CHECK (revoked_at IS NULL OR revoked_at >= created_at),
  CONSTRAINT refresh_tokens_not_self_replaced_check
    CHECK (replaced_by_token_id IS NULL OR replaced_by_token_id <> id)
);

