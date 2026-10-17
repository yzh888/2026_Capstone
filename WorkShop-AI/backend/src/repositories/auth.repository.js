const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

async function createPasswordAccount(client, { passwordHash, userId }) {
  const result = await queryable(client).query(
    `
      INSERT INTO auth_accounts (user_id, provider, password_hash)
      VALUES ($1, 'password', $2)
      RETURNING id, user_id, provider, created_at
    `,
    [userId, passwordHash],
  );

  return {
    id: result.rows[0].id,
    userId: result.rows[0].user_id,
    provider: result.rows[0].provider,
    createdAt: result.rows[0].created_at,
  };
}


async function findOAuthAccount(provider, providerUserId, client) {
  const result = await queryable(client).query(
    `
      SELECT
        users.id,
        users.email,
        users.phone,
        users.display_name,
        users.account_status,
        users.created_at,
        users.updated_at,
        auth_accounts.id AS auth_account_id,
        COALESCE(
          ARRAY_AGG(DISTINCT roles.code ORDER BY roles.code)
            FILTER (WHERE roles.code IS NOT NULL),
          ARRAY[]::VARCHAR[]
        ) AS roles
      FROM auth_accounts
      JOIN users ON users.id = auth_accounts.user_id
      LEFT JOIN user_roles ON user_roles.user_id = users.id
      LEFT JOIN roles ON roles.id = user_roles.role_id
      WHERE auth_accounts.provider = $1
        AND auth_accounts.provider_user_id = $2
      GROUP BY users.id, auth_accounts.id
    `,
    [provider, providerUserId],
  );

  if (result.rowCount === 0) return null;
  const row = result.rows[0];

  return {
    authAccountId: row.auth_account_id,
    user: {
      id: row.id,
      email: row.email,
      phone: row.phone,
      displayName: row.display_name,
      accountStatus: row.account_status,
      roles: row.roles,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
  };
}

async function createOAuthAccount(client, { userId, provider, providerUserId }) {
  const result = await queryable(client).query(
    `
      INSERT INTO auth_accounts (user_id, provider, provider_user_id)
      VALUES ($1, $2, $3)
      RETURNING id, user_id, provider, created_at
    `,
    [userId, provider, providerUserId],
  );

  return {
    id: result.rows[0].id,
    userId: result.rows[0].user_id,
    provider: result.rows[0].provider,
    createdAt: result.rows[0].created_at,
  };
}

async function findPasswordAccountByEmail(email, client) {
  const result = await queryable(client).query(
    `
      SELECT
        users.id,
        users.email,
        users.phone,
        users.display_name,
        users.account_status,
        users.created_at,
        users.updated_at,
        auth_accounts.id AS auth_account_id,
        auth_accounts.password_hash,
        COALESCE(
          ARRAY_AGG(DISTINCT roles.code ORDER BY roles.code)
            FILTER (WHERE roles.code IS NOT NULL),
          ARRAY[]::VARCHAR[]
        ) AS roles
      FROM users
      JOIN auth_accounts
        ON auth_accounts.user_id = users.id
       AND auth_accounts.provider = 'password'
      LEFT JOIN user_roles ON user_roles.user_id = users.id
      LEFT JOIN roles ON roles.id = user_roles.role_id
      WHERE users.email = $1
      GROUP BY users.id, auth_accounts.id
    `,
    [email],
  );

  if (result.rowCount === 0) return null;
  const row = result.rows[0];

  return {
    authAccountId: row.auth_account_id,
    passwordHash: row.password_hash,
    user: {
      id: row.id,
      email: row.email,
      phone: row.phone,
      displayName: row.display_name,
      accountStatus: row.account_status,
      roles: row.roles,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
  };
}

async function createRefreshToken(client, token) {
  await queryable(client).query(
    `
      INSERT INTO refresh_tokens (id, auth_account_id, token_hash, expires_at)
      VALUES ($1, $2, $3, $4)
    `,
    [token.id, token.authAccountId, token.tokenHash, token.expiresAt],
  );
}

async function findRefreshTokenForUpdate(client, tokenHash) {
  const result = await queryable(client).query(
    `
      SELECT
        refresh_tokens.id,
        refresh_tokens.auth_account_id,
        refresh_tokens.expires_at,
        refresh_tokens.revoked_at,
        auth_accounts.user_id
      FROM refresh_tokens
      JOIN auth_accounts ON auth_accounts.id = refresh_tokens.auth_account_id
      WHERE refresh_tokens.token_hash = $1
      FOR UPDATE OF refresh_tokens
    `,
    [tokenHash],
  );

  if (result.rowCount === 0) return null;
  const row = result.rows[0];

  return {
    id: row.id,
    authAccountId: row.auth_account_id,
    userId: row.user_id,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  };
}

async function rotateRefreshToken(client, oldTokenId, newTokenId) {
  await queryable(client).query(
    `
      UPDATE refresh_tokens
      SET revoked_at = NOW(), replaced_by_token_id = $2
      WHERE id = $1 AND revoked_at IS NULL
    `,
    [oldTokenId, newTokenId],
  );
}

async function revokeRefreshTokenByHash(tokenHash, client) {
  await queryable(client).query(
    `
      UPDATE refresh_tokens
      SET revoked_at = COALESCE(revoked_at, NOW())
      WHERE token_hash = $1
    `,
    [tokenHash],
  );
}

// Call with the transaction client used for the account-status update.
async function revokeRefreshTokensForUser(client, userId) {
  const result = await client.query(
    `
      UPDATE refresh_tokens AS tokens
      SET revoked_at = GREATEST(tokens.created_at, clock_timestamp())
      FROM auth_accounts AS accounts
      WHERE tokens.auth_account_id = accounts.id
        AND accounts.user_id = $1
        AND tokens.revoked_at IS NULL
    `,
    [userId],
  );

  return result.rowCount;
}

module.exports = {
  createOAuthAccount,
  createPasswordAccount,
  createRefreshToken,
  findOAuthAccount,
  findPasswordAccountByEmail,
  findRefreshTokenForUpdate,
  revokeRefreshTokenByHash,
  revokeRefreshTokensForUser,
  rotateRefreshToken,
};

