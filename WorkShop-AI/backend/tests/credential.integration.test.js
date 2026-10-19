const request = require('supertest');
const fs = require('fs');
const path = require('path');

const {
  dropTestSchema,
  installTestSchema,
} = require('./helpers/test-schema');

const { app } = require('../src/app');
const {
  closePool,
  getPool,
} = require('../src/config/database');

const {
  absolutePathFor,
  UPLOAD_ROOT,
} = require('../src/config/storage');

jest.setTimeout(60_000);

const PASSWORD = 'a-long-enough-password';
const MISSING_UUID = '00000000-0000-0000-0000-000000000000';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function credentialDir() {
  return path.join(UPLOAD_ROOT, 'private', 'credential');
}

function listCredentialFiles() {
  return fs.existsSync(credentialDir())
    ? fs.readdirSync(credentialDir())
    : [];
}

function sortedCredentialFiles() {
  return [...listCredentialFiles()].sort();
}

function removeFilesCreatedSince(previousFiles) {
  const previous = new Set(previousFiles);

  for (const filename of listCredentialFiles()) {
    if (previous.has(filename)) {
      continue;
    }

    try {
      fs.unlinkSync(path.join(credentialDir(), filename));
    } catch (_error) {
      // Best-effort test cleanup.
    }
  }
}

async function createProviderAccount(email, businessName) {
  const registered = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name: 'Credential Test User',
      email,
      password: PASSWORD,
    });

  expect(registered.status).toBe(201);

  const created = await request(app)
    .post('/api/v1/providers')
    .set(
      'Authorization',
      `Bearer ${registered.body.tokens.accessToken}`,
    )
    .send({
      businessName,
      experienceYears: 5,
    });

  expect(created.status).toBe(201);

  const refreshed = await request(app)
    .post('/api/v1/auth/refresh')
    .send({
      refreshToken: registered.body.tokens.refreshToken,
    });

  expect(refreshed.status).toBe(200);

  return {
    providerId: created.body.provider.id,
    token: refreshed.body.tokens.accessToken,
  };
}

function uploadCredential(providerId, token, fields = {}) {
  let testRequest = request(app)
    .post(`/api/v1/providers/${providerId}/credentials`)
    .set('Authorization', `Bearer ${token}`)
    .field(
      'credentialTypeCode',
      fields.credentialTypeCode || 'professional_licence',
    )
    .field(
      'credentialName',
      fields.credentialName || 'Electrical Licence',
    )
    .field(
      'issuer',
      fields.issuer || 'Test Licensing Authority',
    )
    .field(
      'credentialNumber',
      fields.credentialNumber || 'SECRET-LICENCE-001',
    )
    .field(
      'issueDate',
      fields.issueDate || '2026-01-01',
    )
    .field(
      'expiryDate',
      fields.expiryDate || '2028-01-01',
    )
    .field(
      'isPublic',
      fields.isPublic === undefined
        ? 'true'
        : String(fields.isPublic),
    );

  if (fields.categoryId) {
    testRequest = testRequest.field(
      'categoryId',
      fields.categoryId,
    );
  }

  return testRequest.attach(
    'file',
    PNG,
    fields.filename || 'licence.png',
  );
}

describe('provider credentials', () => {
  let providerId;
  let ownerToken;
  let otherProviderToken;
  let preexistingFiles;

  beforeAll(async () => {
    preexistingFiles = listCredentialFiles();

    await installTestSchema();

    const owner = await createProviderAccount(
      'credential-owner@example.test',
      'Credential Owner Co',
    );

    const other = await createProviderAccount(
      'credential-other@example.test',
      'Other Credential Co',
    );

    providerId = owner.providerId;
    ownerToken = owner.token;
    otherProviderToken = other.token;
  });

  afterAll(async () => {
    removeFilesCreatedSince(preexistingFiles);
    await closePool();
    await dropTestSchema();
  });

  it('creates a credential and returns the owner view', async () => {
    const response = await uploadCredential(
      providerId,
      ownerToken,
    );

    expect(response.status).toBe(201);
    expect(response.body.credential).toMatchObject({
      providerId,
      credentialTypeCode: 'professional_licence',
      credentialName: 'Electrical Licence',
      credentialNumber: 'SECRET-LICENCE-001',
      verificationStatus: 'pending',
      verifiedAt: null,
      isPublic: true,
      originalFilename: 'licence.png',
      mimeType: 'image/png',
      sizeBytes: PNG.length,
    });

    expect(response.body.credential)
      .not.toHaveProperty('documentStorageKey');
  });

  it('allows the owner to list private and pending credentials', async () => {
    const created = await uploadCredential(
      providerId,
      ownerToken,
      {
        credentialNumber: 'OWNER-ONLY-001',
        isPublic: false,
      },
    );

    const response = await request(app)
      .get(`/api/v1/providers/${providerId}/credentials`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(response.status).toBe(200);

    const credential = response.body.credentials.find(
      (item) => item.id === created.body.credential.id,
    );

    expect(credential).toBeDefined();
    expect(credential.credentialNumber).toBe('OWNER-ONLY-001');
    expect(JSON.stringify(response.body))
      .not.toContain('documentStorageKey');
  });

  it('only exposes verified public credentials anonymously', async () => {
    const pending = await uploadCredential(
      providerId,
      ownerToken,
      {
        credentialNumber: 'PENDING-SECRET',
        isPublic: true,
      },
    );

    const verified = await uploadCredential(
      providerId,
      ownerToken,
      {
        credentialNumber: 'VERIFIED-SECRET',
        isPublic: true,
      },
    );

    await getPool().query(
  `
    UPDATE provider_credentials
    SET
      verification_status = 'verified',
      verified_at = NOW()
    WHERE id = $1
  `,
  [verified.body.credential.id],
);

await getPool().query(
  `
    UPDATE providers
    SET verification_status = 'verified'
    WHERE id = $1
  `,
  [providerId],
);

const response = await request(app)
  .get(`/api/v1/providers/${providerId}/credentials`);

    expect(response.status).toBe(200);

    const ids = response.body.credentials.map(
      (credential) => credential.id,
    );

    expect(ids).toContain(verified.body.credential.id);
    expect(ids).not.toContain(pending.body.credential.id);

    const publicCredential = response.body.credentials.find(
      (credential) =>
        credential.id === verified.body.credential.id,
    );

    expect(publicCredential)
      .not.toHaveProperty('credentialNumber');

    expect(publicCredential)
      .not.toHaveProperty('originalFilename');

    expect(publicCredential)
      .not.toHaveProperty('mimeType');

    expect(publicCredential)
      .not.toHaveProperty('sizeBytes');

    expect(publicCredential)
      .not.toHaveProperty('documentStorageKey');
  });

  it('allows only the owner to download the credential file', async () => {
    const created = await uploadCredential(
      providerId,
      ownerToken,
      {
        filename: 'download-test.png',
      },
    );

    const credentialId = created.body.credential.id;

    const ownerResponse = await request(app)
      .get(
        `/api/v1/providers/${providerId}/credentials/${credentialId}/file`,
      )
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(ownerResponse.status).toBe(200);
    expect(ownerResponse.headers['content-type'])
      .toMatch(/^image\/png/);

    expect(ownerResponse.headers['content-disposition'])
      .toContain('download-test.png');

    const otherResponse = await request(app)
      .get(
        `/api/v1/providers/${providerId}/credentials/${credentialId}/file`,
      )
      .set('Authorization', `Bearer ${otherProviderToken}`);

    expect(otherResponse.status).toBe(403);
    expect(otherResponse.body.error.code).toBe('FORBIDDEN');
  });

  it('updates a credential and validates its date range', async () => {
    const created = await uploadCredential(
      providerId,
      ownerToken,
    );

    const credentialId = created.body.credential.id;

    const updated = await request(app)
      .patch(
        `/api/v1/providers/${providerId}/credentials/${credentialId}`,
      )
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        credentialName: 'Updated Licence',
        expiryDate: '2029-01-01',
        isPublic: false,
      });

    expect(updated.status).toBe(200);
    expect(updated.body.credential).toMatchObject({
      credentialName: 'Updated Licence',
      expiryDate: '2029-01-01',
      isPublic: false,
    });

    const invalid = await request(app)
      .patch(
        `/api/v1/providers/${providerId}/credentials/${credentialId}`,
      )
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        expiryDate: '2025-01-01',
      });

    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code)
      .toBe('INVALID_CREDENTIAL_DATES');
  });

  it('deletes the database record and the exact stored file', async () => {
    const filesBefore = sortedCredentialFiles();

    const created = await uploadCredential(
      providerId,
      ownerToken,
    );

    expect(created.status).toBe(201);

    const credentialId = created.body.credential.id;

    const storageResult = await getPool().query(
      `
        SELECT document_storage_key
        FROM provider_credentials
        WHERE id = $1
      `,
      [credentialId],
    );

    expect(storageResult.rowCount).toBe(1);

    const credentialPath = absolutePathFor(
      storageResult.rows[0].document_storage_key,
    );

    expect(fs.existsSync(credentialPath)).toBe(true);

    const deleted = await request(app)
      .delete(
        `/api/v1/providers/${providerId}/credentials/${credentialId}`,
      )
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(deleted.status).toBe(204);
    expect(fs.existsSync(credentialPath)).toBe(false);
    expect(sortedCredentialFiles()).toEqual(filesBefore);

    const remaining = await getPool().query(
      `
        SELECT id
        FROM provider_credentials
        WHERE id = $1
      `,
      [credentialId],
    );

    expect(remaining.rowCount).toBe(0);

    const download = await request(app)
      .get(
        `/api/v1/providers/${providerId}/credentials/${credentialId}/file`,
      )
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(download.status).toBe(404);
    expect(download.body.error.code)
      .toBe('CREDENTIAL_NOT_FOUND');
  });

  it('does not leave a file when category validation fails', async () => {
    const before = sortedCredentialFiles();

    const response = await uploadCredential(
      providerId,
      ownerToken,
      {
        categoryId: MISSING_UUID,
      },
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_CATEGORY');
    expect(sortedCredentialFiles()).toEqual(before);
  });

  it('does not leave a file when request validation fails', async () => {
    const before = sortedCredentialFiles();

    const response = await request(app)
      .post(`/api/v1/providers/${providerId}/credentials`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .field(
        'credentialTypeCode',
        'professional_licence',
      )
      .field('categoryId', 'not-a-uuid')
      .attach(
        'file',
        PNG,
        'invalid-category.png',
      );

    expect(response.status).toBe(400);
    expect(response.body.error.code)
      .toBe('VALIDATION_ERROR');
    expect(sortedCredentialFiles()).toEqual(before);
  });

  it('does not leave a file when another provider uploads', async () => {
    const before = sortedCredentialFiles();

    const response = await uploadCredential(
      providerId,
      otherProviderToken,
      {
        filename: 'unauthorised-credential.png',
      },
    );

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(sortedCredentialFiles()).toEqual(before);
  });

  it('rejects unsupported credential files without storing a file', async () => {
    const before = sortedCredentialFiles();

    const response = await request(app)
      .post(`/api/v1/providers/${providerId}/credentials`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('credentialTypeCode', 'other')
      .attach('file', Buffer.from('plain text'), 'credential.txt');

    expect(response.status).toBe(415);
    expect(response.body.error.code)
      .toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(sortedCredentialFiles()).toEqual(before);
  });

  it('requires a credential file', async () => {
    const response = await request(app)
      .post(`/api/v1/providers/${providerId}/credentials`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('credentialTypeCode', 'other');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('FILE_REQUIRED');
  });

  it('does not change or delete a credential linked to a submission', async () => {
  const linkedProvider = await createProviderAccount(
    'credential-linked@example.test',
    'Linked Credential Co',
  );

  const linkedProviderId = linkedProvider.providerId;
  const linkedToken = linkedProvider.token;

  const created = await uploadCredential(
    linkedProviderId,
    linkedToken,
    {
      credentialName: 'Submitted Licence',
      filename: 'submitted-licence.png',
    },
  );

  expect(created.status).toBe(201);

  const credentialId = created.body.credential.id;

  const stored = await getPool().query(
    `
      SELECT document_storage_key
      FROM provider_credentials
      WHERE id = $1
    `,
    [credentialId],
  );

  const credentialPath = absolutePathFor(
    stored.rows[0].document_storage_key,
  );

  const submission = await getPool().query(
    `
      INSERT INTO provider_verification_submissions (
        provider_id
      )
      VALUES ($1)
      RETURNING id
    `,
    [linkedProviderId],
  );

  await getPool().query(
    `
      INSERT INTO provider_verification_submission_credentials (
        submission_id,
        provider_id,
        credential_id
      )
      VALUES ($1, $2, $3)
    `,
    [
      submission.rows[0].id,
      linkedProviderId,
      credentialId,
    ],
  );

  const updated = await request(app)
    .patch(
      `/api/v1/providers/${linkedProviderId}/credentials/${credentialId}`,
    )
    .set('Authorization', `Bearer ${linkedToken}`)
    .send({
      credentialName: 'Changed After Submission',
    });

  expect(updated.status).toBe(409);
  expect(updated.body.error.code).toBe('CREDENTIAL_LOCKED');

  const deleted = await request(app)
    .delete(
      `/api/v1/providers/${linkedProviderId}/credentials/${credentialId}`,
    )
    .set('Authorization', `Bearer ${linkedToken}`);

  expect(deleted.status).toBe(409);
  expect(deleted.body.error.code).toBe('CREDENTIAL_LOCKED');

  const unchanged = await getPool().query(
    `
      SELECT credential_name
      FROM provider_credentials
      WHERE id = $1
    `,
    [credentialId],
  );

  expect(unchanged.rows[0].credential_name)
    .toBe('Submitted Licence');
  expect(fs.existsSync(credentialPath)).toBe(true);
});

it('hides historical verified credentials when the provider is rejected or suspended', async () => {
  const created = await uploadCredential(
    providerId,
    ownerToken,
    {
      filename: 'historical-licence.png',
    },
  );

  expect(created.status).toBe(201);

  const credentialId = created.body.credential.id;

  await getPool().query(
    `
      UPDATE provider_credentials
      SET
        verification_status = 'verified',
        verified_at = NOW()
      WHERE id = $1
    `,
    [credentialId],
  );

  try {
    await getPool().query(
      `
        UPDATE providers
        SET verification_status = 'verified'
        WHERE id = $1
      `,
      [providerId],
    );

    const whileVerified = await request(app)
      .get(`/api/v1/providers/${providerId}/credentials`);

    expect(whileVerified.status).toBe(200);
    expect(
      whileVerified.body.credentials.map((item) => item.id),
    ).toContain(credentialId);

    for (const status of ['rejected', 'suspended']) {
      await getPool().query(
        `
          UPDATE providers
          SET verification_status = $2
          WHERE id = $1
        `,
        [providerId, status],
      );

      const hidden = await request(app)
        .get(`/api/v1/providers/${providerId}/credentials`);

      expect(hidden.status).toBe(200);
      expect(
        hidden.body.credentials.map((item) => item.id),
      ).not.toContain(credentialId);
    }
  } finally {
    await getPool().query(
      `
        UPDATE providers
        SET verification_status = 'verified'
        WHERE id = $1
      `,
      [providerId],
    );
  }
});

  it('hides public credentials during operational suspension while preserving owner access', async () => {
    const created = await uploadCredential(
      providerId,
      ownerToken,
      { filename: 'operational-suspension-licence.png' },
    );
    expect(created.status).toBe(201);

    const credentialId = created.body.credential.id;
    const url = `/api/v1/providers/${providerId}/credentials`;

    await getPool().query(
      `UPDATE provider_credentials
       SET verification_status = 'verified', verified_at = NOW()
       WHERE id = $1`,
      [credentialId],
    );
    await getPool().query(
      `UPDATE providers SET verification_status = 'verified' WHERE id = $1`,
      [providerId],
    );

    const before = await request(app).get(url);
    expect(before.status).toBe(200);
    expect(before.body.credentials.map((item) => item.id)).toContain(credentialId);

    await getPool().query(
      `UPDATE providers SET operational_status = 'suspended' WHERE id = $1`,
      [providerId],
    );

    try {
      const anonymous = await request(app).get(url);
      expect(anonymous.status).toBe(200);
      expect(anonymous.body.credentials).toEqual([]);
      expect(anonymous.body.pagination.total).toBe(0);

      const otherProvider = await request(app)
        .get(url)
        .set('Authorization', `Bearer ${otherProviderToken}`);
      expect(otherProvider.status).toBe(200);
      expect(otherProvider.body.credentials).toEqual([]);

      const owner = await request(app)
        .get(url)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(owner.status).toBe(200);
      expect(owner.body.credentials.map((item) => item.id)).toContain(credentialId);

      const stored = await getPool().query(
        `SELECT verification_status, operational_status
         FROM providers WHERE id = $1`,
        [providerId],
      );
      expect(stored.rows[0]).toMatchObject({
        verification_status: 'verified',
        operational_status: 'suspended',
      });
    } finally {
      await getPool().query(
        `UPDATE providers SET operational_status = 'active' WHERE id = $1`,
        [providerId],
      );
    }

    const afterRestoration = await request(app).get(url);
    expect(afterRestoration.status).toBe(200);
    expect(afterRestoration.body.credentials.map((item) => item.id)).toContain(credentialId);
  });

  it('keeps the old credential public while replacement is pending, then hides it after approval', async () => {
    const oldUpload = await uploadCredential(
      providerId,
      ownerToken,
      {
        filename: 'old-licence.png',
      },
    );

    const newUpload = await uploadCredential(
      providerId,
      ownerToken,
      {
        filename: 'replacement-licence.png',
      },
    );

    expect(oldUpload.status).toBe(201);
    expect(newUpload.status).toBe(201);

    const oldId = oldUpload.body.credential.id;
    const newId = newUpload.body.credential.id;

    await getPool().query(
      `
      UPDATE provider_credentials
      SET
        verification_status = 'verified',
        verified_at = NOW()
      WHERE id = $1
    `,
      [oldId],
    );

    await getPool().query(
      `
      UPDATE providers
      SET verification_status = 'verified'
      WHERE id = $1
    `,
      [providerId],
    );

    const submission = await getPool().query(
      `
      INSERT INTO provider_verification_submissions (
        provider_id
      )
      VALUES ($1)
      RETURNING id
    `,
      [providerId],
    );

    const submissionId = submission.rows[0].id;

    await getPool().query(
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
        newId,
        oldId,
      ],
    );

    const pendingResponse = await request(app)
      .get(`/api/v1/providers/${providerId}/credentials`);

    expect(pendingResponse.status).toBe(200);

    const pendingIds = pendingResponse.body.credentials.map(
      (item) => item.id,
    );

    expect(pendingIds).toContain(oldId);
    expect(pendingIds).not.toContain(newId);

    const reviewer = await getPool().query(
      `
      INSERT INTO users (
        email,
        display_name
      )
      VALUES ($1, $2)
      RETURNING id
    `,
      [
        'credential-reviewer@example.test',
        'Credential Reviewer',
      ],
    );

    await getPool().query(
      `
      INSERT INTO user_roles (
        user_id,
        role_id
      )
      SELECT $1, id
      FROM roles
      WHERE code = 'admin'
    `,
      [reviewer.rows[0].id],
    );

    await getPool().query(
      `
      UPDATE provider_verification_submissions
      SET
        status = 'verified',
        reviewed_by_user_id = $2,
        reviewed_at = GREATEST(NOW(), submitted_at)
      WHERE id = $1
    `,
      [
        submissionId,
        reviewer.rows[0].id,
      ],
    );

    await getPool().query(
      `
      UPDATE provider_credentials
      SET
        verification_status = 'verified',
        verified_at = NOW()
      WHERE id = $1
    `,
      [newId],
    );

    const approvedResponse = await request(app)
      .get(`/api/v1/providers/${providerId}/credentials`);

    expect(approvedResponse.status).toBe(200);

    const approvedIds = approvedResponse.body.credentials.map(
      (item) => item.id,
    );

    expect(approvedIds).not.toContain(oldId);
    expect(approvedIds).toContain(newId);

    const oldCredential = await getPool().query(
      `
      SELECT
        verification_status,
        document_storage_key
      FROM provider_credentials
      WHERE id = $1
    `,
      [oldId],
    );

    expect(oldCredential.rows[0].verification_status)
      .toBe('verified');
    expect(
      fs.existsSync(
        absolutePathFor(
          oldCredential.rows[0].document_storage_key,
        ),
      ),
    ).toBe(true);
  });

  it('denies private download after the admin role is revoked', async () => {
    const created = await uploadCredential(
      providerId,
      ownerToken,
      {
        filename: 'private-admin-check.png',
      },
    );

    expect(created.status).toBe(201);

    const credentialId = created.body.credential.id;

    const registered = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Temporary Credential Admin',
        email: 'temporary-credential-admin@example.test',
        password: PASSWORD,
      });

    expect(registered.status).toBe(201);

    const adminUserId = registered.body.user.id;

    await getPool().query(
      `
      INSERT INTO user_roles (
        user_id,
        role_id
      )
      SELECT $1, id
      FROM roles
      WHERE code = 'admin'
    `,
      [adminUserId],
    );

    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .send({
        refreshToken:
          registered.body.tokens.refreshToken,
      });

    expect(refreshed.status).toBe(200);

    const adminToken =
      refreshed.body.tokens.accessToken;

    const allowed = await request(app)
      .get(
        `/api/v1/providers/${providerId}/credentials/${credentialId}/file`,
      )
      .set('Authorization', `Bearer ${adminToken}`);

    expect(allowed.status).toBe(200);

    await getPool().query(
      `
      DELETE FROM user_roles
      WHERE user_id = $1
        AND role_id = (
          SELECT id
          FROM roles
          WHERE code = 'admin'
        )
    `,
      [adminUserId],
    );

    const denied = await request(app)
      .get(
        `/api/v1/providers/${providerId}/credentials/${credentialId}/file`,
      )
      .set('Authorization', `Bearer ${adminToken}`);

    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
  });

  it('denies private download when the owner account is suspended', async () => {
    const created = await uploadCredential(
      providerId,
      ownerToken,
      {
        filename: 'private-owner-check.png',
      },
    );

    expect(created.status).toBe(201);

    const owner = await getPool().query(
      `
      SELECT user_id
      FROM providers
      WHERE id = $1
    `,
      [providerId],
    );

    const ownerUserId = owner.rows[0].user_id;
    const credentialId = created.body.credential.id;

    try {
      await getPool().query(
        `
        UPDATE users
        SET account_status = 'suspended'
        WHERE id = $1
      `,
        [ownerUserId],
      );

      const denied = await request(app)
        .get(
          `/api/v1/providers/${providerId}/credentials/${credentialId}/file`,
        )
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(denied.status).toBe(401);
      expect(denied.body.error.code).toBe('ACCOUNT_NOT_AVAILABLE');
    } finally {
      await getPool().query(
        `
        UPDATE users
        SET account_status = 'active'
        WHERE id = $1
      `,
        [ownerUserId],
      );
    }
  });
});
