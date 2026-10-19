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
      name: `Verification list ${prefix}`,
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
      profileDescription: 'Original description',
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
    token: await refreshToken(actor),
  };
}

async function uploadCredential(provider) {
  const response = await request(app)
    .post(`/api/v1/providers/${provider.id}/credentials`)
    .set('Authorization', `Bearer ${provider.token}`)
    .field('credentialTypeCode', 'professional_licence')
    .field('credentialName', 'Test professional licence')
    .field('issuer', 'Test Licensing Authority')
    .field('credentialNumber', 'PRIVATE-LICENCE-123')
    .field('issueDate', '2026-01-01')
    .field('expiryDate', '2099-12-31')
    .field('isPublic', 'true')
    .attach('file', PNG, 'list-snapshot-licence.png');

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

function submit(token, credentials) {
  return request(app)
    .post('/api/v1/providers/me/verification-submissions')
    .set('Authorization', `Bearer ${token}`)
    .send({ credentials });
}

function approve(adminToken, submissionId) {
  return request(app)
    .post(
      `/api/v1/admin/provider-verifications/${submissionId}/decision`,
    )
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ decision: 'approve' });
}

async function ownerList(provider) {
  const response = await request(app)
    .get('/api/v1/providers/me/verification-submissions')
    .set('Authorization', `Bearer ${provider.token}`);

  expect(response.status).toBe(200);
  return response.body.submissions;
}

async function adminList(admin, providerId, status) {
  const response = await request(app)
    .get('/api/v1/admin/provider-verifications')
    .set('Authorization', `Bearer ${admin.token}`)
    .query({ providerId, status });

  expect(response.status).toBe(200);
  return response.body.submissions;
}

function expectSubmissionIdentity(
  submissions,
  submissionId,
  expected,
) {
  const submission = submissions.find(
    (item) => item.id === submissionId,
  );

  expect(submission).toBeDefined();
  expect(submission.provider).toMatchObject(expected);
}

describe('verification submission list snapshots', () => {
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

  it('keeps each application identity in owner and admin lists', async () => {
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

    const details = await request(app)
      .put('/api/v1/providers/me/business-details')
      .set('Authorization', `Bearer ${provider.token}`)
      .send({
        entityType: 'individual',
        commercialStatus: 'non_merchant',
        legalName: 'Registered Business',
        tradeName: null,
        registeredBrandName: null,
        taxOffice: null,
        taxNumber: 'PRIVATE-TAX-123',
        mersisNumber: null,
        kepAddress: null,
        registeredLocationId: location.rows[0].id,
      });

    expect(details.status).toBe(200);

    const credentialId = await uploadCredential(provider);
    const firstSubmission = await submit(
      provider.token,
      [{ credentialId }],
    );

    expect(firstSubmission.status).toBe(201);

    const firstId = firstSubmission.body.submission.id;
    const firstApproval = await approve(admin.token, firstId);

    expect(firstApproval.status).toBe(200);

    const originalIdentity = {
      businessName: 'Original Studio',
      profileDescription: 'Original description',
      experienceYears: 3,
    };

    const changed = await request(app)
      .patch('/api/v1/providers/me')
      .set('Authorization', `Bearer ${provider.token}`)
      .send({
        businessName: 'Revised Studio',
        profileDescription: 'Revised description',
        experienceYears: 8,
      });

    expect(changed.status).toBe(200);

    // The approved application's list entry retains its submitted identity.
    expectSubmissionIdentity(
      await ownerList(provider),
      firstId,
      originalIdentity,
    );
    expectSubmissionIdentity(
      await adminList(admin, provider.id, 'verified'),
      firstId,
      originalIdentity,
    );

    const secondSubmission = await submit(provider.token, []);

    expect(secondSubmission.status).toBe(201);

    const secondId = secondSubmission.body.submission.id;
    const revisedIdentity = {
      businessName: 'Revised Studio',
      profileDescription: 'Revised description',
      experienceYears: 8,
    };

    const duringReviewOwnerList = await ownerList(provider);

    expectSubmissionIdentity(
      duringReviewOwnerList,
      firstId,
      originalIdentity,
    );
    expectSubmissionIdentity(
      duringReviewOwnerList,
      secondId,
      revisedIdentity,
    );

    expectSubmissionIdentity(
      await adminList(admin, provider.id, 'pending'),
      secondId,
      revisedIdentity,
    );

    const secondApproval = await approve(admin.token, secondId);

    expect(secondApproval.status).toBe(200);

    const approvedOwnerList = await ownerList(provider);
    const approvedAdminList = await adminList(
      admin,
      provider.id,
      'verified',
    );

    for (const submissions of [
      approvedOwnerList,
      approvedAdminList,
    ]) {
      expectSubmissionIdentity(
        submissions,
        firstId,
        originalIdentity,
      );
      expectSubmissionIdentity(
        submissions,
        secondId,
        revisedIdentity,
      );
    }
  });
});