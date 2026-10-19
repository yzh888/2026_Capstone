const fs = require('node:fs');
const request = require('supertest');

const {
  dropTestSchema,
  installTestSchema,
} = require('./helpers/test-schema');

const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const { absolutePathFor } = require('../src/config/storage');
const {
  createProviderEvidenceRepository,
} = require('../src/ai-v3/repositories/provider-evidence.repository');

jest.setTimeout(60_000);

const PASSWORD = 'a-long-enough-password';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

let actorNumber = 0;
const uploadedFilePaths = [];
const evidenceRepository = createProviderEvidenceRepository();

async function registerActor(prefix) {
  actorNumber += 1;

  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name: `AI snapshot ${prefix}`,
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
      businessName: 'Approved Studio',
      profileDescription: 'Approved description',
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

function businessDetails(registeredLocationId) {
  return {
    entityType: 'individual',
    commercialStatus: 'non_merchant',
    legalName: 'Registered Business',
    tradeName: null,
    registeredBrandName: null,
    taxOffice: null,
    taxNumber: 'PRIVATE-TAX-123',
    mersisNumber: null,
    kepAddress: null,
    registeredLocationId,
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
    .attach('file', PNG, 'ai-snapshot-licence.png');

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

async function readAiEvidence(
  providerId,
  serviceId,
  categoryId,
) {
  const location = {
    latitude: -33.8688,
    longitude: 151.2093,
  };
  const client = getPool();

  const searched = await evidenceRepository.search(
    {
      categories: [categoryId],
      verified: true,
      location,
      query: null,
      after: null,
      limit: 10,
    },
    client,
  );

  const detailed = await evidenceRepository.details(
    [providerId],
    [serviceId],
    {
      category_ids: [categoryId],
      verified_only: true,
    },
    location,
    client,
  );

  return {
    searchRow: searched.find(
      (row) => row.service_id === serviceId,
    ),
    detailRow: detailed.find(
      (row) => row.service_id === serviceId,
    ),
  };
}

function expectPublicIdentity(evidence, expected) {
  expect(evidence.searchRow).toMatchObject(expected);
  expect(evidence.detailRow).toMatchObject(expected);

  expect(JSON.stringify(evidence))
    .not.toContain('PRIVATE-TAX-123');
  expect(JSON.stringify(evidence))
    .not.toContain('PRIVATE-LICENCE-123');
}

describe('AI V3 provider evidence approved snapshot', () => {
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

  it('keeps approved identity during review and switches after approval', async () => {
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

    const savedDetails = await request(app)
      .put('/api/v1/providers/me/business-details')
      .set('Authorization', `Bearer ${provider.token}`)
      .send(businessDetails(locationId));

    expect(savedDetails.status).toBe(200);

    const credentialId = await uploadCredential(provider);
    const firstSubmission = await submit(
      provider.token,
      [{ credentialId }],
    );

    expect(firstSubmission.status).toBe(201);

    const firstApproval = await approve(
      admin.token,
      firstSubmission.body.submission.id,
    );

    expect(firstApproval.status).toBe(200);

    const category = await getPool().query(
      `SELECT id FROM categories WHERE slug = 'electrician'`,
    );
    const categoryId = category.rows[0].id;

    const service = await getPool().query(
      `
        INSERT INTO services (
          provider_id,
          category_id,
          title,
          description,
          price_minor,
          currency,
          status
        )
        VALUES (
          $1, $2, 'Electrical installation',
          'Test service', 5000, 'TRY', 'active'
        )
        RETURNING id
      `,
      [provider.id, categoryId],
    );
    const serviceId = service.rows[0].id;

    await getPool().query(
      `
        INSERT INTO provider_service_areas (
          provider_id,
          location_id,
          radius_km
        )
        VALUES ($1, $2, 20)
      `,
      [provider.id, locationId],
    );

    const approvedIdentity = {
      business_name: 'Approved Studio',
      profile_description: 'Approved description',
      experience_years: 3,
      verification_status: 'verified',
    };

    expectPublicIdentity(
      await readAiEvidence(provider.id, serviceId, categoryId),
      approvedIdentity,
    );

    const draft = await request(app)
      .patch('/api/v1/providers/me')
      .set('Authorization', `Bearer ${provider.token}`)
      .send({
        businessName: 'Draft Studio',
        profileDescription: 'Draft description',
        experienceYears: 8,
      });

    expect(draft.status).toBe(200);

    // Editing the current Provider row must not publish the draft.
    expectPublicIdentity(
      await readAiEvidence(provider.id, serviceId, categoryId),
      approvedIdentity,
    );

    const secondSubmission = await submit(provider.token, []);

    expect(secondSubmission.status).toBe(201);

    // The verified Provider keeps the previous public identity
    // throughout the business-only review.
    expectPublicIdentity(
      await readAiEvidence(provider.id, serviceId, categoryId),
      approvedIdentity,
    );

    const secondApproval = await approve(
      admin.token,
      secondSubmission.body.submission.id,
    );

    expect(secondApproval.status).toBe(200);

    const updatedIdentity = {
      business_name: 'Draft Studio',
      profile_description: 'Draft description',
      experience_years: 8,
      verification_status: 'verified',
    };

    expectPublicIdentity(
      await readAiEvidence(provider.id, serviceId, categoryId),
      updatedIdentity,
    );

    const suspended = await request(app)
      .patch(`/api/v1/admin/providers/${provider.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ operationalStatus: 'suspended' });

    expect(suspended.status).toBe(200);
    expect(suspended.body.provider).toMatchObject({
      operationalStatus: 'suspended',
      verificationStatus: 'verified',
    });

    try {
      const hidden = await readAiEvidence(provider.id, serviceId, categoryId);
      expect(hidden.searchRow).toBeUndefined();
      expect(hidden.detailRow).toBeUndefined();
    } finally {
      const restored = await request(app)
        .patch(`/api/v1/admin/providers/${provider.id}/status`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ operationalStatus: 'active' });

      expect(restored.status).toBe(200);
    }

    expectPublicIdentity(
      await readAiEvidence(provider.id, serviceId, categoryId),
      updatedIdentity,
    );
  });
});