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
});
