const { getPool } = require('../config/database');
const { FIELDS, decryptField, encryptField } = require('../utils/field-encryption');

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
    operationalStatus: row.operational_status,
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
    taxNumber: decryptField(row.tax_number, FIELDS.TAX_NUMBER, row.provider_id),
    mersisNumber: decryptField(row.mersis_number, FIELDS.MERSIS_NUMBER, row.provider_id),
    kepAddress: row.kep_address,
    registeredLocationId: row.registered_location_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAdminProviderListItem(row) {
  if (!row) return null;

  return {
    id: row.id,
    userId: row.user_id,
    businessName: row.business_name,
    ownerDisplayName: row.owner_display_name,
    accountStatus: row.account_status,
    hasProviderRole: row.has_provider_role,
    verificationStatus: row.verification_status,
    operationalStatus: row.operational_status,
    createdAt: row.created_at,
  };
}

function mapAdminProviderDetail(row) {
  if (!row) return null;

  return {
    ...mapAdminProviderListItem(row),
    ownerEmail: row.owner_email,
    profileDescription: row.profile_description,
    experienceYears: row.experience_years,
    ratingAverage: Number(row.rating_average),
    ratingCount: row.rating_count,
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
  operational_status,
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
  p.operational_status,
  p.rating_average,
  p.rating_count,
  p.profile_image_storage_key,
  p.created_at,
  p.updated_at
`;

const providerRoleExistsSql = `
  EXISTS (
    SELECT 1
    FROM user_roles provider_user_roles
    JOIN roles provider_roles
      ON provider_roles.id = provider_user_roles.role_id
    WHERE provider_user_roles.user_id = p.user_id
      AND provider_roles.code = 'provider'
  )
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
      JOIN users u ON u.id = p.user_id
      ${approvedSnapshotJoin}
      WHERE p.id = $1
        AND p.operational_status = 'active'
        AND p.verification_status NOT IN ('rejected', 'suspended')
        AND u.account_status = 'active'
        AND ${providerRoleExistsSql}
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

async function updateAdminProviderOperationalStatus(
  providerId,
  expectedStatus,
  targetStatus,
  client,
) {
  const result = await queryable(client).query(
    `
      UPDATE providers
      SET operational_status = $3
      WHERE id = $1
        AND operational_status = $2
        AND (
          ($2 = 'active' AND $3 = 'suspended')
          OR ($2 = 'suspended' AND $3 = 'active')
        )
      RETURNING id
    `,
    [providerId, expectedStatus, targetStatus],
  );

  return result.rowCount > 0;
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
      encryptField(details.taxNumber, FIELDS.TAX_NUMBER, providerId),
      encryptField(details.mersisNumber, FIELDS.MERSIS_NUMBER, providerId),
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
    "p.operational_status = 'active'",
    "p.verification_status NOT IN ('rejected', 'suspended')",
    "u.account_status = 'active'",
    providerRoleExistsSql,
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
      JOIN users u ON u.id = p.user_id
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

async function listAdminProviders(
  { page, limit, operationalStatus, verificationStatus, accountStatus, q },
  client,
) {
  const conditions = [];
  const values = [];

  if (operationalStatus) {
    values.push(operationalStatus);
    conditions.push(`p.operational_status = $${values.length}`);
  }

  if (verificationStatus) {
    values.push(verificationStatus);
    conditions.push(`p.verification_status = $${values.length}`);
  }

  if (accountStatus) {
    values.push(accountStatus);
    conditions.push(`u.account_status = $${values.length}`);
  }

  if (q) {
    values.push(q.trim().toLowerCase());
    const position = values.length;
    conditions.push(`
      (
        POSITION($${position} IN LOWER(p.business_name)) > 0
        OR POSITION($${position} IN LOWER(u.display_name)) > 0
        OR POSITION($${position} IN LOWER(u.email)) > 0
      )
    `);
  }

  const whereClause = conditions.length
    ? `WHERE ${conditions.join(' AND ')}`
    : '';
  const database = queryable(client);

  const countResult = await database.query(
    `
      SELECT COUNT(*)::INTEGER AS total
      FROM providers p
      JOIN users u ON u.id = p.user_id
      ${whereClause}
    `,
    values,
  );

  const listValues = [...values, limit, (page - 1) * limit];
  const result = await database.query(
    `
      SELECT
        p.id,
        p.user_id,
        p.business_name,
        p.verification_status,
        p.operational_status,
        p.created_at,
        u.display_name AS owner_display_name,
        u.account_status,
        ${providerRoleExistsSql} AS has_provider_role
      FROM providers p
      JOIN users u ON u.id = p.user_id
      ${whereClause}
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT $${listValues.length - 1}
      OFFSET $${listValues.length}
    `,
    listValues,
  );

  return {
    items: result.rows.map(mapAdminProviderListItem),
    total: countResult.rows[0].total,
  };
}

async function findAdminProviderById(providerId, client) {
  const result = await queryable(client).query(
    `
      SELECT
        p.id,
        p.user_id,
        p.business_name,
        p.profile_description,
        p.experience_years,
        p.verification_status,
        p.operational_status,
        p.rating_average,
        p.rating_count,
        p.created_at,
        p.updated_at,
        u.display_name AS owner_display_name,
        u.email AS owner_email,
        u.account_status,
        ${providerRoleExistsSql} AS has_provider_role
      FROM providers p
      JOIN users u ON u.id = p.user_id
      WHERE p.id = $1
    `,
    [providerId],
  );

  return mapAdminProviderDetail(result.rows[0]);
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
  findAdminProviderById,
  findProviderById,
  findProviderByUserId,
  findPublicProviderById,
  listAdminProviders,
  listProviders,
  lockProviderById,
  putProviderBusinessDetails,
  setProviderProfileImage,
  updateAdminProviderOperationalStatus,
  updateProvider,
};