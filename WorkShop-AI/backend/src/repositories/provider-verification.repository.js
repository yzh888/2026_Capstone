const { getPool } = require('../config/database');
const { FIELDS, decryptField } = require('../utils/field-encryption');

function queryable(client) {
  return client || getPool();
}

function mapSubmission(row) {
  if (!row) return null;

  return {
    id: row.id,
    providerId: row.provider_id,
    status: row.status,
    submittedAt: row.submitted_at,
    reviewedByUserId: row.reviewed_by_user_id,
    reviewedAt: row.reviewed_at,
    reviewNote: row.review_note,
    rejectionReason: row.rejection_reason,
    reviewerDisplayName: row.reviewer_display_name,

    provider: {
      id: row.provider_id,
      userId: row.provider_user_id,
      ownerDisplayName: row.owner_display_name,
      ownerEmail: row.owner_email,
      businessName: row.business_name,
      profileDescription: row.profile_description,
      experienceYears: row.experience_years,
      verificationStatus: row.provider_verification_status,
    },
  };
}

const submissionSelect = `
  s.id,
  s.provider_id,
  s.status,
  s.submitted_at,
  s.reviewed_by_user_id,
  s.reviewed_at,
  s.review_note,
  s.rejection_reason,
  p.user_id AS provider_user_id,
  CASE
    WHEN snapshot.submission_id IS NOT NULL
      THEN snapshot.business_name
    ELSE p.business_name
  END AS business_name,
  CASE
    WHEN snapshot.submission_id IS NOT NULL
      THEN snapshot.profile_description
    ELSE p.profile_description
  END AS profile_description,
  CASE
    WHEN snapshot.submission_id IS NOT NULL
      THEN snapshot.experience_years
    ELSE p.experience_years
  END AS experience_years,
  p.verification_status AS provider_verification_status,
  owner.display_name AS owner_display_name,
  owner.email AS owner_email,
  reviewer.display_name AS reviewer_display_name
`;

const submissionJoins = `
  FROM provider_verification_submissions s
  JOIN providers p ON p.id = s.provider_id
  LEFT JOIN provider_verification_snapshots snapshot
    ON snapshot.submission_id = s.id
  JOIN users owner ON owner.id = p.user_id
  LEFT JOIN users reviewer ON reviewer.id = s.reviewed_by_user_id
`;

async function listSubmissions(
  { status, providerId, page, limit },
  client,
) {
  const conditions = [];
  const values = [];

  if (status) {
    values.push(status);
    conditions.push(`s.status = $${values.length}`);
  }

  if (providerId) {
    values.push(providerId);
    conditions.push(`s.provider_id = $${values.length}`);
  }

  const whereClause = conditions.length
    ? `WHERE ${conditions.join(' AND ')}`
    : '';

  const database = queryable(client);

  const countResult = await database.query(
    `
      SELECT COUNT(*)::INTEGER AS total
      FROM provider_verification_submissions s
      ${whereClause}
    `,
    values,
  );

  const listValues = [
    ...values,
    limit,
    (page - 1) * limit,
  ];

  const result = await database.query(
    `
      SELECT ${submissionSelect}
      ${submissionJoins}
      ${whereClause}
      ORDER BY s.submitted_at DESC, s.id DESC
      LIMIT $${listValues.length - 1}
      OFFSET $${listValues.length}
    `,
    listValues,
  );

  return {
    items: result.rows.map(mapSubmission),
    total: countResult.rows[0].total,
  };
}

async function findSubmissionById(submissionId, client) {
  const result = await queryable(client).query(
    `
      SELECT ${submissionSelect}
      ${submissionJoins}
      WHERE s.id = $1
    `,
    [submissionId],
  );

  return mapSubmission(result.rows[0]);
}

async function findPendingSubmissionByProviderId(
  providerId,
  client,
) {
  const result = await queryable(client).query(
    `
      SELECT id
      FROM provider_verification_submissions
      WHERE provider_id = $1
        AND status = 'pending'
    `,
    [providerId],
  );

  return result.rows[0]?.id ?? null;
}

async function isCurrentActiveAdmin(userId, client) {
  const result = await queryable(client).query(
    `
      SELECT EXISTS (
        SELECT 1
        FROM users u
        JOIN user_roles ur ON ur.user_id = u.id
        JOIN roles r ON r.id = ur.role_id
        WHERE u.id = $1
          AND u.account_status = 'active'
          AND r.code = 'admin'
      ) AS allowed
    `,
    [userId],
  );

  return result.rows[0].allowed;
}

async function lockProviderForVerification(
  client,
  providerId,
) {
  const result = await client.query(
    `
      SELECT
        p.id,
        p.user_id,
        p.verification_status,
        u.account_status
      FROM providers p
      JOIN users u ON u.id = p.user_id
      WHERE p.id = $1
      FOR UPDATE OF p
    `,
    [providerId],
  );

  const row = result.rows[0];
  if (!row) return null;

  return {
    id: row.id,
    userId: row.user_id,
    verificationStatus: row.verification_status,
    ownerAccountStatus: row.account_status,
  };
}

async function lockSubmissionById(
  client,
  submissionId,
) {
  const result = await client.query(
    `
      SELECT id, provider_id, status
      FROM provider_verification_submissions
      WHERE id = $1
      FOR UPDATE
    `,
    [submissionId],
  );

  const row = result.rows[0];
  if (!row) return null;

  return {
    id: row.id,
    providerId: row.provider_id,
    status: row.status,
  };
}

async function lockCredentialsForSubmission(
  client,
  providerId,
  credentialIds,
) {
  const result = await client.query(
    `
      SELECT
        c.id,
        c.provider_id,
        c.verification_status,
        EXISTS (
          SELECT 1
          FROM provider_verification_submission_credentials link
          JOIN provider_verification_submissions approved
            ON approved.id = link.submission_id
          WHERE link.provider_id = c.provider_id
            AND link.replaces_credential_id = c.id
            AND approved.status = 'verified'
        ) AS already_replaced
      FROM provider_credentials c
      WHERE c.provider_id = $1
        AND c.id = ANY($2::UUID[])
      ORDER BY c.id
      FOR UPDATE OF c
    `,
    [providerId, credentialIds],
  );

  return result.rows.map((row) => ({
    id: row.id,
    providerId: row.provider_id,
    verificationStatus: row.verification_status,
    alreadyReplaced: row.already_replaced,
  }));
}

async function findPreviouslySubmittedCredentialIds(
  client,
  providerId,
  credentialIds,
) {
  const result = await client.query(
    `
      SELECT DISTINCT credential_id
      FROM provider_verification_submission_credentials
      WHERE provider_id = $1
        AND credential_id = ANY($2::UUID[])
    `,
    [providerId, credentialIds],
  );

  return result.rows.map((row) => row.credential_id);
}

async function createSubmission(client, providerId) {
  const result = await client.query(
    `
      INSERT INTO provider_verification_submissions (provider_id)
      VALUES ($1)
      RETURNING id
    `,
    [providerId],
  );

  return result.rows[0].id;
}

async function createSubmissionSnapshot(
  client,
  submissionId,
  providerId,
) {
  const result = await client.query(
    `
      INSERT INTO provider_verification_snapshots (
        submission_id,
        business_name,
        profile_description,
        experience_years,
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
        business_details_created_at,
        business_details_updated_at
      )
      SELECT
        s.id,
        p.business_name,
        p.profile_description,
        p.experience_years,
        b.entity_type,
        b.commercial_status,
        b.legal_name,
        b.trade_name,
        b.registered_brand_name,
        b.tax_office,
        b.tax_number,
        b.mersis_number,
        b.kep_address,
        b.registered_location_id,
        b.created_at,
        b.updated_at
      FROM provider_verification_submissions s
      JOIN providers p ON p.id = s.provider_id
      JOIN provider_business_details b ON b.provider_id = p.id
      WHERE s.id = $1
        AND s.provider_id = $2
      RETURNING submission_id
    `,
    [submissionId, providerId],
  );

  return result.rowCount === 1;
}

async function addSubmissionCredentials(
  client,
  submissionId,
  providerId,
  credentials,
) {
  for (const credential of credentials) {
    await client.query(
      `
        INSERT INTO provider_verification_submission_credentials (
          submission_id,
          provider_id,
          credential_id,
          replaces_credential_id
        )
        VALUES ($1, $2, $3, $4)
      `,
      [
        submissionId,
        providerId,
        credential.credentialId,
        credential.replacesCredentialId ?? null,
      ],
    );
  }
}

async function findBusinessDetailsByProviderId(
  providerId,
  client,
) {
  const result = await queryable(client).query(
    `
      SELECT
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
      FROM provider_business_details
      WHERE provider_id = $1
    `,
    [providerId],
  );

  const row = result.rows[0];
  if (!row) return null;

  return {
    entityType: row.entity_type,
    commercialStatus: row.commercial_status,
    legalName: row.legal_name,
    tradeName: row.trade_name,
    registeredBrandName: row.registered_brand_name,
    taxOffice: row.tax_office,
    taxNumber: decryptField(row.tax_number, FIELDS.TAX_NUMBER, providerId),
    mersisNumber: decryptField(row.mersis_number, FIELDS.MERSIS_NUMBER, providerId),
    kepAddress: row.kep_address,
    registeredLocationId: row.registered_location_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function findSubmissionSnapshot(
  submissionId,
  client,
) {
  const result = await queryable(client).query(
    `
      SELECT
        snapshot.business_name,
        snapshot.profile_description,
        snapshot.experience_years,
        snapshot.entity_type,
        snapshot.commercial_status,
        snapshot.legal_name,
        snapshot.trade_name,
        snapshot.registered_brand_name,
        snapshot.tax_office,
        snapshot.tax_number,
        snapshot.mersis_number,
        snapshot.kep_address,
        snapshot.registered_location_id,
        snapshot.business_details_created_at,
        snapshot.business_details_updated_at,
        snapshot.captured_at,
        submission.provider_id
      FROM provider_verification_snapshots snapshot
      JOIN provider_verification_submissions submission
        ON submission.id = snapshot.submission_id
      WHERE snapshot.submission_id = $1
    `,
    [submissionId],
  );

  const row = result.rows[0];
  if (!row) return null;

  return {
    businessName: row.business_name,
    profileDescription: row.profile_description,
    experienceYears: row.experience_years,
    businessDetails: {
      entityType: row.entity_type,
      commercialStatus: row.commercial_status,
      legalName: row.legal_name,
      tradeName: row.trade_name,
      registeredBrandName: row.registered_brand_name,
      taxOffice: row.tax_office,
      // The snapshot holds ciphertext copied from provider_business_details,
      // which is bound to the provider that owns the submission.
      taxNumber: decryptField(row.tax_number, FIELDS.TAX_NUMBER, row.provider_id),
      mersisNumber: decryptField(row.mersis_number, FIELDS.MERSIS_NUMBER, row.provider_id),
      kepAddress: row.kep_address,
      registeredLocationId: row.registered_location_id,
      createdAt: row.business_details_created_at,
      updatedAt: row.business_details_updated_at,
    },
    capturedAt: row.captured_at,
  };
}

async function listSubmissionCredentials(
  submissionId,
  client,
) {
  const result = await queryable(client).query(
    `
      SELECT
        c.id,
        c.provider_id,
        c.category_id,
        c.credential_type_code,
        c.credential_name,
        c.issuer,
        c.credential_number,
        c.issue_date,
        c.expiry_date,
        c.verification_status,
        c.verified_at,
        c.rejection_reason,
        c.original_filename,
        c.mime_type,
        c.size_bytes,
        c.created_at,
        link.replaces_credential_id,
        old.credential_type_code AS old_type_code,
        old.credential_name AS old_name,
        old.verification_status AS old_status,
        old.original_filename AS old_filename
      FROM provider_verification_submission_credentials link
      JOIN provider_credentials c
        ON c.id = link.credential_id
       AND c.provider_id = link.provider_id
      LEFT JOIN provider_credentials old
        ON old.id = link.replaces_credential_id
       AND old.provider_id = link.provider_id
      WHERE link.submission_id = $1
      ORDER BY c.created_at, c.id
    `,
    [submissionId],
  );

  return result.rows.map((row) => ({
    id: row.id,
    providerId: row.provider_id,
    categoryId: row.category_id,
    credentialTypeCode: row.credential_type_code,
    credentialName: row.credential_name,
    issuer: row.issuer,
    credentialNumber: decryptField(row.credential_number, FIELDS.CREDENTIAL_NUMBER, row.provider_id),
    issueDate: row.issue_date,
    expiryDate: row.expiry_date,
    verificationStatus: row.verification_status,
    verifiedAt: row.verified_at,
    rejectionReason: row.rejection_reason,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes === null
      ? null
      : Number(row.size_bytes),
    createdAt: row.created_at,
    replacesCredential: row.replaces_credential_id
      ? {
          id: row.replaces_credential_id,
          credentialTypeCode: row.old_type_code,
          credentialName: row.old_name,
          verificationStatus: row.old_status,
          originalFilename: row.old_filename,
        }
      : null,
  }));
}

async function markSubmissionDecision(
  client,
  submissionId,
  { status, reviewerUserId, reviewNote, rejectionReason },
) {
  const result = await client.query(
    `
      UPDATE provider_verification_submissions
      SET
        status = $2,
        reviewed_by_user_id = $3,
        reviewed_at = GREATEST(CLOCK_TIMESTAMP(), submitted_at),
        review_note = $4,
        rejection_reason = $5
      WHERE id = $1
        AND status = 'pending'
      RETURNING id
    `,
    [
      submissionId,
      status,
      reviewerUserId,
      reviewNote ?? null,
      rejectionReason ?? null,
    ],
  );

  return result.rowCount === 1;
}

async function setSubmittedCredentialStatus(
  client,
  submissionId,
  status,
  rejectionReason,
) {
  const result = await client.query(
    `
      UPDATE provider_credentials c
      SET
        verification_status = $2::varchar,
        verified_at = CASE
          WHEN $2::varchar = 'verified' THEN CLOCK_TIMESTAMP()
          ELSE NULL
        END,
        rejection_reason = CASE
          WHEN $2::varchar = 'rejected' THEN $3
          ELSE NULL
        END
      WHERE c.id IN (
        SELECT credential_id
        FROM provider_verification_submission_credentials
        WHERE submission_id = $1
      )
        AND c.verification_status = 'pending'
    `,
    [submissionId, status, rejectionReason ?? null],
  );

  return result.rowCount;
}

async function setProviderVerificationStatus(
  client,
  providerId,
  status,
) {
  const result = await client.query(
    `
      UPDATE providers
      SET verification_status = $2
      WHERE id = $1
      RETURNING id
    `,
    [providerId, status],
  );

  return result.rowCount === 1;
}

module.exports = {
  addSubmissionCredentials,
  createSubmission,
  createSubmissionSnapshot,
  findBusinessDetailsByProviderId,
  findPendingSubmissionByProviderId,
  findPreviouslySubmittedCredentialIds,
  findSubmissionById,
  findSubmissionSnapshot,
  isCurrentActiveAdmin,
  listSubmissionCredentials,
  listSubmissions,
  lockCredentialsForSubmission,
  lockProviderForVerification,
  lockSubmissionById,
  markSubmissionDecision,
  setProviderVerificationStatus,
  setSubmittedCredentialStatus,
};