const fs = require('node:fs');
const request = require('supertest');

const {
  dropTestSchema,
  installTestSchema,
} = require('./helpers/test-schema');

const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const { absolutePathFor } = require('../src/config/storage');

jest.setTimeout(60_000);

const PASSWORD = 'a-long-enough-password';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

let actorNumber = 0;
const uploadedFilePaths = [];

async function registerActor(prefix) {
  actorNumber += 1;

  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name: `Business resubmission ${prefix}`,
      email: `${prefix}-${actorNumber}@example.test`,
      password: PASSWORD,
    });

  expect(response.status).toBe(201);

  return {
    userId: response.body.user.id,
    token: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
  };
}

async function refreshToken(actor) {
  const response = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ refreshToken: actor.refreshToken });

  expect(response.status).toBe(200);
  return response.body.tokens.accessToken;
}

async function createProvider() {
  const actor = await registerActor('provider');

  const response = await request(app)
    .post('/api/v1/providers')
    .set('Authorization', `Bearer ${actor.token}`)
    .send({
      businessName: 'Original Studio',
      profileDescription: 'Original public description',
      experienceYears: 3,
    });

  expect(response.status).toBe(201);

  return {
    id: response.body.provider.id,
    token: await refreshToken(actor),
  };
}

async function createAdmin() {
  const actor = await registerActor('admin');

  await getPool().query(
    `
      INSERT INTO user_roles (user_id, role_id)
      SELECT $1, id
      FROM roles
      WHERE code = 'admin'
    `,
    [actor.userId],
  );

  return {
    userId: actor.userId,
    token: await refreshToken(actor),
  };
}

function businessDetails(legalName, registeredLocationId) {
  return {
    entityType: 'individual',
    commercialStatus: 'non_merchant',
    legalName,
    tradeName: null,
    registeredBrandName: null,
    taxOffice: null,
    taxNumber: 'PRIVATE-TAX-123',
    mersisNumber: null,
    kepAddress: null,
    registeredLocationId,
  };
}

function putDetails(token, body) {
  return request(app)
    .put('/api/v1/providers/me/business-details')
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

function submit(token, credentials) {
  return request(app)
    .post('/api/v1/providers/me/verification-submissions')
    .set('Authorization', `Bearer ${token}`)
    .send({ credentials });
}

function decide(adminToken, submissionId, body) {
  return request(app)
    .post(
      `/api/v1/admin/provider-verifications/${submissionId}/decision`,
    )
    .set('Authorization', `Bearer ${adminToken}`)
    .send(body);
}

async function uploadCredential(provider) {
  const response = await request(app)
    .post(`/api/v1/providers/${provider.id}/credentials`)
    .set('Authorization', `Bearer ${provider.token}`)
    .field('credentialTypeCode', 'professional_licence')
    .field('credentialName', 'Original professional licence')
    .field('issuer', 'Test Licensing Authority')
    .field('credentialNumber', 'PRIVATE-LICENCE-123')
    .field('issueDate', '2026-01-01')
    .field('expiryDate', '2099-12-31')
    .field('isPublic', 'true')
    .attach('file', PNG, 'resubmission-licence.png');

  expect(response.status).toBe(201);

  const credentialId = response.body.credential.id;
  const stored = await getPool().query(
    `
      SELECT document_storage_key
      FROM provider_credentials
      WHERE id = $1
    `,
    [credentialId],
  );

  uploadedFilePaths.push(
    absolutePathFor(stored.rows[0].document_storage_key),
  );

  return credentialId;
}

async function providerStatus(provider) {
  const response = await request(app)
    .get('/api/v1/providers/me')
    .set('Authorization', `Bearer ${provider.token}`);

  expect(response.status).toBe(200);
  return response.body.provider.verificationStatus;
}

async function publicCredentialIds(providerId) {
  const response = await request(app)
    .get(`/api/v1/providers/${providerId}/credentials`);

  expect(response.status).toBe(200);

  return response.body.credentials.map(
    (credential) => credential.id,
  );
}

async function adminSubmission(admin, submissionId) {
  const response = await request(app)
    .get(
      `/api/v1/admin/provider-verifications/${submissionId}`,
    )
    .set('Authorization', `Bearer ${admin.token}`);

  expect(response.status).toBe(200);
  return response.body.submission;
}

describe('business-only verification rejection and resubmission', () => {
  beforeAll(async () => {
    await installTestSchema();
  });

  afterAll(async () => {
    for (const filePath of uploadedFilePaths) {
      fs.rmSync(filePath, { force: true });
    }

    await closePool();
    await dropTestSchema();
  });

  it('reuses approved credentials after correcting rejected business details', async () => {
    const provider = await createProvider();
    const admin = await createAdmin();

    const location = await getPool().query(
      `
        INSERT INTO locations (
          country_code,
          city,
          latitude,
          longitude
        )
        VALUES ('AU', 'Sydney', -33.8688, 151.2093)
        RETURNING id
      `,
    );
    const locationId = location.rows[0].id;

    const originalDetails = await putDetails(
      provider.token,
      businessDetails('Original Registered Business', locationId),
    );

    expect(originalDetails.status).toBe(200);

    const credentialId = await uploadCredential(provider);
    const initialSubmission = await submit(
      provider.token,
      [{ credentialId }],
    );

    expect(initialSubmission.status).toBe(201);

    const initialApproval = await decide(
      admin.token,
      initialSubmission.body.submission.id,
      { decision: 'approve' },
    );

    expect(initialApproval.status).toBe(200);
    expect(await providerStatus(provider)).toBe('verified');
    expect(await publicCredentialIds(provider.id))
      .toContain(credentialId);

    const changedDetails = await putDetails(
      provider.token,
      businessDetails('Rejected Revision', locationId),
    );

    expect(changedDetails.status).toBe(200);

    const rejectedSubmission = await submit(
      provider.token,
      [],
    );

    expect(rejectedSubmission.status).toBe(201);
    expect(await providerStatus(provider)).toBe('verified');
    expect(await publicCredentialIds(provider.id))
      .toContain(credentialId);

    const rejectedSubmissionId =
      rejectedSubmission.body.submission.id;

    const rejection = await decide(
      admin.token,
      rejectedSubmissionId,
      {
        decision: 'reject',
        rejectionReason: 'Registered name needs correction.',
      },
    );

    expect(rejection.status).toBe(200);
    expect(rejection.body.submission.status).toBe('rejected');
    expect(rejection.body.submission.reviewedByUserId)
      .toBe(admin.userId);
    expect(rejection.body.submission.reviewedAt)
      .toBeTruthy();
    expect(await providerStatus(provider)).toBe('rejected');
    expect(await publicCredentialIds(provider.id))
      .not.toContain(credentialId);

    const unchangedResubmission = await submit(
      provider.token,
      [],
    );

    expect(unchangedResubmission.status).toBe(409);
    expect(unchangedResubmission.body.error.code)
      .toBe('BUSINESS_DETAILS_UNCHANGED');

    const correctedDetails = await putDetails(
      provider.token,
      businessDetails('Corrected Registered Business', locationId),
    );

    expect(correctedDetails.status).toBe(200);

    const newSubmission = await submit(
      provider.token,
      [],
    );

    expect(newSubmission.status).toBe(201);
    expect(newSubmission.body.submission.status).toBe('pending');
    expect(await providerStatus(provider)).toBe('pending');
    expect(await publicCredentialIds(provider.id))
      .not.toContain(credentialId);

    const newSubmissionId = newSubmission.body.submission.id;
    const pendingDetail = await adminSubmission(
      admin,
      newSubmissionId,
    );

    expect(pendingDetail.businessDetails.legalName)
      .toBe('Corrected Registered Business');
    expect(pendingDetail.credentials).toEqual([]);

    const secondApproval = await decide(
      admin.token,
      newSubmissionId,
      { decision: 'approve' },
    );

    expect(secondApproval.status).toBe(200);
    expect(await providerStatus(provider)).toBe('verified');
    expect(await publicCredentialIds(provider.id))
      .toContain(credentialId);

    const oldDetail = await adminSubmission(
      admin,
      rejectedSubmissionId,
    );

    expect(oldDetail.status).toBe('rejected');
    expect(oldDetail.rejectionReason)
      .toBe('Registered name needs correction.');
    expect(oldDetail.reviewedByUserId).toBe(admin.userId);
    expect(oldDetail.reviewedAt).toBeTruthy();
    expect(oldDetail.businessDetails.legalName)
      .toBe('Rejected Revision');

    const latestDetail = await adminSubmission(
      admin,
      newSubmissionId,
    );

    expect(latestDetail.status).toBe('verified');
    expect(latestDetail.businessDetails.legalName)
      .toBe('Corrected Registered Business');
  });
});