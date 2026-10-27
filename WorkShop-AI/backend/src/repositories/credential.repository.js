const { getPool } = require('../config/database');
const { FIELDS, decryptField, encryptField } = require('../utils/field-encryption');

function queryable(client) {
  return client || getPool();
}

function mapDateOnly(value) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'string') {
    return value;
  }

  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function mapCredential(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    providerId: row.provider_id,
    categoryId: row.category_id,

    credentialTypeCode: row.credential_type_code,
    credentialName: row.credential_name,
    issuer: row.issuer,
    credentialNumber: decryptField(row.credential_number, FIELDS.CREDENTIAL_NUMBER, row.provider_id),

    documentStorageKey: row.document_storage_key,

    issueDate: mapDateOnly(row.issue_date),
    expiryDate: mapDateOnly(row.expiry_date),

    verificationStatus: row.verification_status,
    verifiedAt: row.verified_at,
    rejectionReason: row.rejection_reason,

    isPublic: row.is_public,

    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes:
      row.size_bytes === null
        ? null
        : Number(row.size_bytes),

    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const credentialColumns = `
  id,
  provider_id,
  category_id,
  credential_type_code,
  credential_name,
  issuer,
  credential_number,
  document_storage_key,
  issue_date,
  expiry_date,
  verification_status,
  verified_at,
  rejection_reason,
  is_public,
  original_filename,
  mime_type,
  size_bytes,
  created_at,
  updated_at
`;

async function createCredential(
  providerId,
  credential,
  client,
) {
  const result = await queryable(client).query(
    `
      INSERT INTO provider_credentials (
        provider_id,
        category_id,
        credential_type_code,
        credential_name,
        issuer,
        credential_number,
        document_storage_key,
        issue_date,
        expiry_date,
        is_public,
        original_filename,
        mime_type,
        size_bytes
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,
        $5,
        $6,
        $7,
        $8,
        $9,
        $10,
        $11,
        $12,
        $13
      )
      RETURNING ${credentialColumns}
    `,
    [
      providerId,
      credential.categoryId ?? null,
      credential.credentialTypeCode,
      credential.credentialName ?? null,
      credential.issuer ?? null,
      encryptField(credential.credentialNumber ?? null, FIELDS.CREDENTIAL_NUMBER, providerId),
      credential.documentStorageKey,
      credential.issueDate ?? null,
      credential.expiryDate ?? null,
      credential.isPublic ?? false,
      credential.originalFilename ?? null,
      credential.mimeType ?? null,
      credential.sizeBytes ?? null,
    ],
  );

  return mapCredential(result.rows[0]);
}

async function findCredentialById(
  credentialId,
  client,
) {
  const result = await queryable(client).query(
    `
      SELECT ${credentialColumns}
      FROM provider_credentials
      WHERE id = $1
    `,
    [credentialId],
  );

  return mapCredential(result.rows[0]);
}

async function lockProviderForCredentialMutation(
  client,
  providerId,
) {
  const result = await client.query(
    `
      SELECT id
      FROM providers
      WHERE id = $1
      FOR UPDATE
    `,
    [providerId],
  );

  return result.rows[0]?.id ?? null;
}

async function isCredentialLocked(
  credentialId,
  client,
) {
  const result = await queryable(client).query(
    `
      SELECT
        c.verification_status <> 'pending'
        OR EXISTS (
          SELECT 1
          FROM provider_verification_submission_credentials link
          WHERE link.credential_id = c.id
             OR link.replaces_credential_id = c.id
        ) AS locked
      FROM provider_credentials c
      WHERE c.id = $1
    `,
    [credentialId],
  );

  return result.rows[0]?.locked ?? null;
}

async function listCredentialsByProvider(
  providerId,
  {
    page,
    limit,
    publicOnly = false,
  },
  client,
) {
  const conditions = [
    'provider_id = $1',
  ];

  const values = [
    providerId,
  ];

  if (publicOnly) {
    conditions.push('is_public = TRUE');
    conditions.push("verification_status = 'verified'");

    conditions.push(`
      EXISTS (
        SELECT 1
        FROM providers p
        WHERE p.id = provider_credentials.provider_id
          AND p.verification_status = 'verified'
      )
    `);

    conditions.push(`
      NOT EXISTS (
        SELECT 1
        FROM provider_verification_submission_credentials link
        JOIN provider_verification_submissions submission
          ON submission.id = link.submission_id
        WHERE link.replaces_credential_id = provider_credentials.id
          AND submission.status = 'verified'
      )
    `);
  }

  const whereClause = conditions.join(' AND ');
  const offset = (page - 1) * limit;
  const database = queryable(client);

  const [itemsResult, countResult] = await Promise.all([
    database.query(
      `
        SELECT ${credentialColumns}
        FROM provider_credentials
        WHERE ${whereClause}
        ORDER BY
          created_at DESC,
          id DESC
        LIMIT $${values.length + 1}
        OFFSET $${values.length + 2}
      `,
      [
        ...values,
        limit,
        offset,
      ],
    ),

    database.query(
      `
        SELECT COUNT(*)::INTEGER AS count
        FROM provider_credentials
        WHERE ${whereClause}
      `,
      values,
    ),
  ]);

  return {
    items: itemsResult.rows.map(mapCredential),
    total: countResult.rows[0].count,
  };
}

// providerId must be the credential's owner (already verified by the
// service): the credential number ciphertext is bound to it.
async function updateCredential(
  credentialId,
  changes,
  client,
  providerId,
) {
  const columnMap = {
    categoryId: 'category_id',
    credentialName: 'credential_name',
    issuer: 'issuer',
    credentialNumber: 'credential_number',
    issueDate: 'issue_date',
    expiryDate: 'expiry_date',
    isPublic: 'is_public',
  };

  const entries = Object.entries(changes).filter(
    ([field, value]) =>
      Object.hasOwn(columnMap, field)
      && value !== undefined,
  );

  if (entries.length === 0) {
    return findCredentialById(
      credentialId,
      client,
    );
  }

  const assignments = entries.map(
    ([field], index) =>
      `${columnMap[field]} = $${index + 2}`,
  );

  const values = entries.map(
    ([field, value]) => (
      field === 'credentialNumber'
        ? encryptField(value, FIELDS.CREDENTIAL_NUMBER, providerId)
        : value
    ),
  );

  const result = await queryable(client).query(
    `
      UPDATE provider_credentials
      SET ${assignments.join(', ')}
      WHERE id = $1
        AND verification_status = 'pending'
        AND NOT EXISTS (
          SELECT 1
          FROM provider_verification_submission_credentials link
          WHERE link.credential_id = provider_credentials.id
             OR link.replaces_credential_id = provider_credentials.id
        )
      RETURNING ${credentialColumns}
    `,
    [
      credentialId,
      ...values,
    ],
  );

  return mapCredential(result.rows[0]);
}

async function deleteCredential(
  credentialId,
  client,
) {
  const result = await queryable(client).query(
    `
      DELETE FROM provider_credentials
      WHERE id = $1
        AND verification_status = 'pending'
        AND NOT EXISTS (
          SELECT 1
          FROM provider_verification_submission_credentials link
          WHERE link.credential_id = provider_credentials.id
             OR link.replaces_credential_id = provider_credentials.id
        )
      RETURNING ${credentialColumns}
    `,
    [credentialId],
  );

  return mapCredential(result.rows[0]);
}

module.exports = {
  createCredential,
  deleteCredential,
  findCredentialById,
  isCredentialLocked,
  listCredentialsByProvider,
  lockProviderForCredentialMutation,
  mapCredential,
  updateCredential,
};