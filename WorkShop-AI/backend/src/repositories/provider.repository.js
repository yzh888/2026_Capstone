const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

function mapProvider(row) {
  if (!row) return null;

  return {
    id: row.id,
    userId: row.user_id,
    businessName: row.business_name,
    profileDescription: row.profile_description,
    experienceYears: row.experience_years,
    verificationStatus: row.verification_status,
    ratingAverage: Number(row.rating_average),
    ratingCount: row.rating_count,
    profileImageStorageKey: row.profile_image_storage_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const providerColumns = `
  id,
  user_id,
  business_name,
  profile_description,
  experience_years,
  verification_status,
  rating_average,
  rating_count,
  profile_image_storage_key,
  created_at,
  updated_at
`;

async function createProvider(client, userId, profile) {
  const result = await queryable(client).query(
    `
      INSERT INTO providers (user_id, business_name, profile_description, experience_years)
      VALUES ($1, $2, $3, $4)
      RETURNING ${providerColumns}
    `,
    [
      userId,
      profile.businessName,
      profile.profileDescription ?? null,
      profile.experienceYears ?? 0,
    ],
  );

  return mapProvider(result.rows[0]);
}

async function findProviderById(providerId, client) {
  const result = await queryable(client).query(
    `SELECT ${providerColumns} FROM providers WHERE id = $1`,
    [providerId],
  );

  return mapProvider(result.rows[0]);
}

async function findProviderByUserId(userId, client) {
  const result = await queryable(client).query(
    `SELECT ${providerColumns} FROM providers WHERE user_id = $1`,
    [userId],
  );

  return mapProvider(result.rows[0]);
}

async function updateProvider(providerId, changes, client) {
  const columnMap = {
    businessName: 'business_name',
    profileDescription: 'profile_description',
    experienceYears: 'experience_years',
  };
  const entries = Object.entries(changes).filter(([, value]) => value !== undefined);
  const assignments = entries.map(
    ([field], index) => `${columnMap[field]} = $${index + 2}`,
  );
  const values = entries.map(([, value]) => value);

  const result = await queryable(client).query(
    `
      UPDATE providers
      SET ${assignments.join(', ')}
      WHERE id = $1
      RETURNING ${providerColumns}
    `,
    [providerId, ...values],
  );

  return mapProvider(result.rows[0]);
}

async function listProviders(
  { page, limit, verificationStatus, minRating },
  client,
) {
  const conditions = [
    "verification_status NOT IN ('rejected', 'suspended')",
  ];
  const values = [];

  if (verificationStatus) {
    values.push(verificationStatus);
    conditions.push(`verification_status = $${values.length}`);
  }

  if (minRating !== undefined) {
    values.push(minRating);
    conditions.push(`rating_average >= $${values.length}`);
  }

  values.push(limit, (page - 1) * limit);

  const result = await queryable(client).query(
    `
      SELECT
        ${providerColumns},
        COUNT(*) OVER()::INTEGER AS total_count
      FROM providers
      WHERE ${conditions.join(' AND ')}
      ORDER BY rating_average DESC, rating_count DESC, created_at DESC, id
      LIMIT $${values.length - 1}
      OFFSET $${values.length}
    `,
    values,
  );

  return {
    items: result.rows.map(mapProvider),
    total: result.rows[0]?.total_count || 0,
  };
}

async function setProviderProfileImage(providerId, storageKey, client) {
  const result = await queryable(client).query(
    `
      UPDATE providers
      SET profile_image_storage_key = $2
      WHERE id = $1
      RETURNING ${providerColumns}
    `,
    [providerId, storageKey],
  );

  return mapProvider(result.rows[0]);
}

async function clearProviderProfileImage(providerId, client) {
  return setProviderProfileImage(providerId, null, client);
}

module.exports = {
  clearProviderProfileImage,
  createProvider,
  findProviderById,
  findProviderByUserId,
  listProviders,
  setProviderProfileImage,
  updateProvider,
 };
