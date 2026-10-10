const { getPool } = require('../config/database');
const { toPublicUrl } = require('../config/storage');

function queryable(client) {
  return client || getPool();
}

function mapUser(row) {
  if (!row) return null;

  return {
    id: row.id,
    email: row.email,
    phone: row.phone,
    displayName: row.display_name,
    accountStatus: row.account_status,
    // The storage key stays internal; clients only get the public URL.
    profileImageUrl: toPublicUrl(row.profile_image_storage_key),
    roles: row.roles || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function createUser(client, { displayName, email }) {
  const result = await queryable(client).query(
    `
      INSERT INTO users (display_name, email)
      VALUES ($1, $2)
      RETURNING id, email, phone, display_name, account_status, created_at, updated_at
    `,
    [displayName, email],
  );

  return mapUser({ ...result.rows[0], roles: [] });
}

async function assignRoleByCode(client, userId, roleCode) {
  const roleResult = await queryable(client).query('SELECT id FROM roles WHERE code = $1', [roleCode]);

  if (roleResult.rowCount === 0) {
    throw new Error(`Required role is not seeded: ${roleCode}`);
  }

  await queryable(client).query(
    `
      INSERT INTO user_roles (user_id, role_id)
      VALUES ($1, $2)
      ON CONFLICT (user_id, role_id) DO NOTHING
    `,
    [userId, roleResult.rows[0].id],
  );
}

async function findUserByEmail(email, client) {
  const result = await queryable(client).query(
    'SELECT id FROM users WHERE email = $1',
    [email],
  );
  if (result.rowCount === 0) return null;
  return findUserById(result.rows[0].id, client);
}

async function findUserById(userId, client) {
  const result = await queryable(client).query(
    `
      SELECT
        users.id,
        users.email,
        users.phone,
        users.display_name,
        users.account_status,
        users.profile_image_storage_key,
        users.created_at,
        users.updated_at,
        COALESCE(
          ARRAY_AGG(DISTINCT roles.code ORDER BY roles.code)
            FILTER (WHERE roles.code IS NOT NULL),
          ARRAY[]::VARCHAR[]
        ) AS roles
      FROM users
      LEFT JOIN user_roles ON user_roles.user_id = users.id
      LEFT JOIN roles ON roles.id = user_roles.role_id
      WHERE users.id = $1
      GROUP BY users.id
    `,
    [userId],
  );

  return mapUser(result.rows[0]);
}

async function updateUser(userId, changes, client) {
  const columnMap = {
    displayName: 'display_name',
    phone: 'phone',
  };
  const entries = Object.entries(changes).filter(([, value]) => value !== undefined);
  const assignments = entries.map(
    ([field], index) => `${columnMap[field]} = $${index + 2}`,
  );
  const values = entries.map(([, value]) => value);

  const result = await queryable(client).query(
    `
      UPDATE users
      SET ${assignments.join(', ')}
      WHERE id = $1
      RETURNING id
    `,
    [userId, ...values],
  );

  if (result.rowCount === 0) return null;
  return findUserById(userId, client);
}

// Sets the account avatar and returns the key it replaced (or null), so the
// caller can delete the old file. FOR UPDATE serialises two uploads for the
// same user: each one sees the key the other one wrote.
async function setUserProfileImage(userId, storageKey, client) {
  const result = await queryable(client).query(
    `
      WITH previous AS (
        SELECT id, profile_image_storage_key
        FROM users
        WHERE id = $1
        FOR UPDATE
      )
      UPDATE users
      SET profile_image_storage_key = $2
      FROM previous
      WHERE users.id = previous.id
      RETURNING previous.profile_image_storage_key AS previous_key
    `,
    [userId, storageKey],
  );

  if (result.rowCount === 0) return { found: false, previousKey: null };
  return { found: true, previousKey: result.rows[0].previous_key };
}

async function clearUserProfileImage(userId, client) {
  return setUserProfileImage(userId, null, client);
}

module.exports = {
  assignRoleByCode,
  clearUserProfileImage,
  createUser,
  findUserByEmail,
  findUserById,
  setUserProfileImage,
  updateUser,
};

