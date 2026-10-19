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

// Admin customer queries require the customer role and exclude admin accounts.
const managedCustomerPredicate = `
  EXISTS (
    SELECT 1
    FROM user_roles AS customer_user_roles
    JOIN roles AS customer_roles
      ON customer_roles.id = customer_user_roles.role_id
    WHERE customer_user_roles.user_id = users.id
      AND customer_roles.code = 'customer'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM user_roles AS admin_user_roles
    JOIN roles AS admin_roles
      ON admin_roles.id = admin_user_roles.role_id
    WHERE admin_user_roles.user_id = users.id
      AND admin_roles.code = 'admin'
  )
`;

const rolesSelectSql = `
  COALESCE(
    (
      SELECT ARRAY_AGG(roles.code ORDER BY roles.code)
      FROM user_roles
      JOIN roles ON roles.id = user_roles.role_id
      WHERE user_roles.user_id = users.id
    ),
    ARRAY[]::VARCHAR[]
  )
`;

function mapAdminCustomerListItem(row) {
  return {
    id: row.id,
    displayName: row.display_name,
    accountStatus: row.account_status,
    roles: row.roles,
    createdAt: row.created_at,
  };
}

function mapAdminCustomerDetail(row) {
  if (!row) return null;

  return {
    ...mapAdminCustomerListItem(row),
    email: row.email,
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

// Internal authentication data.
async function findAuthStateById(userId, client) {
  const result = await queryable(client).query(
    `
      SELECT
        users.id,
        users.account_status,
        users.auth_version,
        ${rolesSelectSql} AS roles
      FROM users
      WHERE users.id = $1
    `,
    [userId],
  );

  if (result.rowCount === 0) return null;

  const row = result.rows[0];
  return {
    id: row.id,
    accountStatus: row.account_status,
    authVersion: row.auth_version,
    roles: row.roles,
  };
}

async function listAdminCustomers({ page, limit, status, q }, client) {
  const conditions = [managedCustomerPredicate];
  const values = [];

  if (status) {
    values.push(status);
    conditions.push(`users.account_status = $${values.length}`);
  }

  if (q) {
    values.push(q.trim().toLowerCase());
    const position = values.length;
    conditions.push(
      `(
        POSITION($${position} IN LOWER(users.display_name)) > 0
        OR POSITION($${position} IN LOWER(users.email)) > 0
      )`,
    );
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;
  const database = queryable(client);

  const countResult = await database.query(
    `
      SELECT COUNT(*)::INTEGER AS total
      FROM users
      ${whereClause}
    `,
    values,
  );

  const listValues = [...values, limit, (page - 1) * limit];
  const result = await database.query(
    `
      SELECT
        users.id,
        users.display_name,
        users.account_status,
        users.created_at,
        ${rolesSelectSql} AS roles
      FROM users
      ${whereClause}
      ORDER BY users.created_at DESC, users.id DESC
      LIMIT $${listValues.length - 1}
      OFFSET $${listValues.length}
    `,
    listValues,
  );

  return {
    items: result.rows.map(mapAdminCustomerListItem),
    total: countResult.rows[0].total,
  };
}

async function findAdminCustomerById(customerId, client) {
  const result = await queryable(client).query(
    `
      SELECT
        users.id,
        users.email,
        users.display_name,
        users.account_status,
        users.created_at,
        users.updated_at,
        ${rolesSelectSql} AS roles
      FROM users
      WHERE users.id = $1
        AND ${managedCustomerPredicate}
    `,
    [customerId],
  );

  return mapAdminCustomerDetail(result.rows[0]);
}

// The service supplies a valid active <-> suspended transition and a transaction client. A conditional UPDATE makes a stale or concurrent transition detectable.
async function updateAdminCustomerStatus(
  customerId,
  expectedStatus,
  targetStatus,
  client,
) {
  const result = await queryable(client).query(
    `
      UPDATE users
      SET
        account_status = $3,
        auth_version = CASE
          WHEN $3 = 'suspended' THEN users.auth_version + 1
          ELSE users.auth_version
        END
      WHERE users.id = $1
        AND users.account_status = $2
        AND (
          ($2 = 'active' AND $3 = 'suspended')
          OR ($2 = 'suspended' AND $3 = 'active')
        )
        AND ${managedCustomerPredicate}
      RETURNING users.id
    `,
    [customerId, expectedStatus, targetStatus],
  );

  return result.rowCount > 0;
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
  findAdminCustomerById,
  findAuthStateById,
  findUserByEmail,
  findUserById,
  listAdminCustomers,
  setUserProfileImage,
  updateAdminCustomerStatus,
  updateUser,
};