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

function mapBusinessDetails(row) {
  if (!row) return null;

  return {
    id: row.id,
    providerId: row.provider_id,
    entityType: row.entity_type,
    commercialStatus: row.commercial_status,
    legalName: row.legal_name,
    tradeName: row.trade_name,
    registeredBrandName: row.registered_brand_name,
    taxOffice: row.tax_office,
    taxNumber: row.tax_number,
    mersisNumber: row.mersis_number,
    kepAddress: row.kep_address,
    registeredLocationId: row.registered_location_id,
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

const approvedSnapshotJoin = `
  LEFT JOIN LATERAL (
    SELECT
      snapshot.submission_id,
      snapshot.business_name,
      snapshot.profile_description,
      snapshot.experience_years
    FROM provider_verification_submissions submission
    JOIN provider_verification_snapshots snapshot
      ON snapshot.submission_id = submission.id
    WHERE submission.provider_id = p.id
      AND submission.status = 'verified'
    ORDER BY submission.submitted_at DESC, submission.id DESC
    LIMIT 1
  ) approved ON TRUE
`;

const publicProviderColumns = `
  p.id,
  p.user_id,
  CASE
    WHEN approved.submission_id IS NOT NULL
      THEN approved.business_name
    ELSE p.business_name
  END AS business_name,
  CASE
    WHEN approved.submission_id IS NOT NULL
      THEN approved.profile_description
    ELSE p.profile_description
  END AS profile_description,
  CASE
    WHEN approved.submission_id IS NOT NULL
      THEN approved.experience_years
    ELSE p.experience_years
  END AS experience_years,
  p.verification_status,
  p.rating_average,
  p.rating_count,
  p.profile_image_storage_key,
  p.created_at,
  p.updated_at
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

async function findPublicProviderById(providerId, client) {
  const result = await queryable(client).query(
    `
      SELECT ${publicProviderColumns}
      FROM providers p
      ${approvedSnapshotJoin}
      WHERE p.id = $1
    `,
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

async function lockProviderById(client, providerId) {
  const result = await client.query(
    `
      SELECT ${providerColumns}
      FROM providers
      WHERE id = $1
      FOR UPDATE
    `,
    [providerId],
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

async function putProviderBusinessDetails(
  client,
  providerId,
  details,
) {
  const result = await client.query(
    `
      INSERT INTO provider_business_details (
        provider_id,
        entity_type,
        commercial_status,
        legal_name,
        trade_name,
        registered_brand_name,
        tax_office,
        tax_number,
        mersis_number,
        kep_address,
        registered_location_id
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
      )
      ON CONFLICT (provider_id)
      DO UPDATE SET
        entity_type = EXCLUDED.entity_type,
        commercial_status = EXCLUDED.commercial_status,
        legal_name = EXCLUDED.legal_name,
        trade_name = EXCLUDED.trade_name,
        registered_brand_name = EXCLUDED.registered_brand_name,
        tax_office = EXCLUDED.tax_office,
        tax_number = EXCLUDED.tax_number,
        mersis_number = EXCLUDED.mersis_number,
        kep_address = EXCLUDED.kep_address,
        registered_location_id = EXCLUDED.registered_location_id
      RETURNING
        id,
        provider_id,
        entity_type,
        commercial_status,
        legal_name,
        trade_name,
        registered_brand_name,
        tax_office,
        tax_number,
        mersis_number,
        kep_address,
        registered_location_id,
        created_at,
        updated_at
    `,
    [
      providerId,
      details.entityType,
      details.commercialStatus,
      details.legalName,
      details.tradeName,
      details.registeredBrandName,
      details.taxOffice,
      details.taxNumber,
      details.mersisNumber,
      details.kepAddress,
      details.registeredLocationId,
    ],
  );

  return mapBusinessDetails(result.rows[0]);
}

async function listProviders(
  { page, limit, verificationStatus, minRating },
  client,
) {
  const conditions = [
    "p.verification_status NOT IN ('rejected', 'suspended')",
  ];
  const values = [];

  if (verificationStatus) {
    values.push(verificationStatus);
    conditions.push(`p.verification_status = $${values.length}`);
  }

  if (minRating !== undefined) {
    values.push(minRating);
    conditions.push(`p.rating_average >= $${values.length}`);
  }

  values.push(limit, (page - 1) * limit);

  const result = await queryable(client).query(
    `
      SELECT
        ${publicProviderColumns},
        COUNT(*) OVER()::INTEGER AS total_count
      FROM providers p
      ${approvedSnapshotJoin}
      WHERE ${conditions.join(' AND ')}
      ORDER BY
        p.rating_average DESC,
        p.rating_count DESC,
        p.created_at DESC,
        p.id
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
  findPublicProviderById,
  listProviders,
  lockProviderById,
  putProviderBusinessDetails,
  setProviderProfileImage,
  updateProvider,
};