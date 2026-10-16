const fs = require('node:fs');
const request = require('supertest');

const {
  dropTestSchema,
  installTestSchema,
} = require('./helpers/test-schema');

const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const { absolutePathFor } = require('../src/config/storage');
const recommendationRepository = require(
  '../src/repositories/recommendation.repository',
);
const searchRepository = require(
  '../src/repositories/search.repository',
);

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
      name: `Business details ${prefix}`,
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
      businessName: 'Original Approved Studio',
      profileDescription: 'Original public description',
      experienceYears: 3,
    });

  expect(response.status).toBe(201);

  return {
    id: response.body.provider.id,
    userId: actor.userId,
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
    .field('credentialName', 'Test professional licence')
    .field('issuer', 'Test Licensing Authority')
    .field('credentialNumber', 'PRIVATE-LICENCE-123')
    .field('issueDate', '2026-01-01')
    .field('expiryDate', '2099-12-31')
    .field('isPublic', 'true')
    .attach('file', PNG, 'business-details-licence.png');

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

async function currentProviderStatus(provider) {
  const response = await request(app)
    .get('/api/v1/providers/me')
    .set('Authorization', `Bearer ${provider.token}`);

  expect(response.status).toBe(200);
  return response.body.provider.verificationStatus;
}

async function publicViews(providerId, serviceId, categoryId) {
  const profile = await request(app)
    .get(`/api/v1/providers/${providerId}`);

  const list = await request(app)
    .get('/api/v1/providers');

  expect(profile.status).toBe(200);
  expect(list.status).toBe(200);

  const listedProvider = list.body.providers.find(
    (item) => item.id === providerId,
  );

  const searched = await searchRepository.search({
    page: 1,
    limit: 20,
    sort: 'newest',
    categoryId,
  });

  const searchItem = searched.items.find(
    (item) => item.serviceId === serviceId,
  );

  const recommendations =
    await recommendationRepository.findRecommendationCandidates({
      categorySlug: 'electrician',
      latitude: -33.8688,
      longitude: 151.2093,
      radiusKm: 10,
      limit: 10,
    });

  const recommended = recommendations.find(
    (item) => item.serviceId === serviceId,
  );

  return {
    profile: profile.body.provider,
    listedProvider,
    searchItem,
    recommended,
  };
}

function expectPublicName(views, expectedName) {
  expect(views.profile.businessName).toBe(expectedName);
  expect(views.listedProvider.businessName).toBe(expectedName);
  expect(views.searchItem.businessName).toBe(expectedName);
  expect(views.recommended.businessName).toBe(expectedName);
}

describe('provider business details and verification snapshots', () => {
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

  it('keeps approved public details until the next decision', async () => {
    const customer = await registerActor('customer');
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

    const privateLocation = await getPool().query(
      `
        INSERT INTO locations (
          country_code,
          city,
          visibility,
          owner_user_id
        )
        VALUES ('AU', 'Sydney', 'private', $1)
        RETURNING id
      `,
      [customer.userId],
    );

    const beforeDetails = await request(app)
      .get('/api/v1/providers/me/business-details')
      .set('Authorization', `Bearer ${provider.token}`);

    expect(beforeDetails.status).toBe(200);
    expect(beforeDetails.body.businessDetails).toBeNull();

    const anonymous = await request(app)
      .get('/api/v1/providers/me/business-details');

    expect(anonymous.status).toBe(401);

    const customerDenied = await request(app)
      .get('/api/v1/providers/me/business-details')
      .set('Authorization', `Bearer ${customer.token}`);

    expect(customerDenied.status).toBe(403);

    const firstDetails = businessDetails(
      'Original Registered Business',
      locationId,
    );

    const forbiddenLocation = await putDetails(
      provider.token,
      {
        ...firstDetails,
        registeredLocationId: privateLocation.rows[0].id,
      },
    );

    expect(forbiddenLocation.status).toBe(400);
    expect(forbiddenLocation.body.error.code)
      .toBe('INVALID_REGISTERED_LOCATION');

    const forbiddenReviewField = await putDetails(
      provider.token,
      {
        ...firstDetails,
        reviewedByUserId: admin.userId,
      },
    );

    expect(forbiddenReviewField.status).toBe(400);
    expect(forbiddenReviewField.body.error.code)
      .toBe('VALIDATION_ERROR');

    const saved = await putDetails(provider.token, firstDetails);

    expect(saved.status).toBe(200);
    expect(saved.body.businessDetails).toMatchObject({
      legalName: 'Original Registered Business',
      taxNumber: 'PRIVATE-TAX-123',
    });

    const ownerRead = await request(app)
      .get('/api/v1/providers/me/business-details')
      .set('Authorization', `Bearer ${provider.token}`);

    expect(ownerRead.status).toBe(200);
    expect(ownerRead.body.businessDetails.legalName)
      .toBe('Original Registered Business');

    expect(await currentProviderStatus(provider))
      .toBe('unverified');

    const credentialId = await uploadCredential(provider);

    // Uploading a credential alone must not verify the Provider.
    expect(await currentProviderStatus(provider))
      .toBe('unverified');

    const firstSubmission = await submit(
      provider.token,
      [{ credentialId }],
    );

    expect(firstSubmission.status).toBe(201);
    expect(await currentProviderStatus(provider))
      .toBe('pending');

    const firstSubmissionId =
      firstSubmission.body.submission.id;

    const blockedDetails = await putDetails(
      provider.token,
      businessDetails('Changed While Pending', locationId),
    );

    expect(blockedDetails.status).toBe(409);
    expect(blockedDetails.body.error.code)
      .toBe('VERIFICATION_ALREADY_PENDING');

    const blockedProfile = await request(app)
      .patch('/api/v1/providers/me')
      .set('Authorization', `Bearer ${provider.token}`)
      .send({ businessName: 'Changed While Pending' });

    expect(blockedProfile.status).toBe(409);
    expect(blockedProfile.body.error.code)
      .toBe('VERIFICATION_ALREADY_PENDING');

    const firstApproval = await decide(
      admin.token,
      firstSubmissionId,
      { decision: 'approve' },
    );

    expect(firstApproval.status).toBe(200);
    expect(await currentProviderStatus(provider))
      .toBe('verified');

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

    const initialPublic = await publicViews(
      provider.id,
      serviceId,
      categoryId,
    );

    expectPublicName(
      initialPublic,
      'Original Approved Studio',
    );
    expect(
      JSON.stringify(initialPublic),
    ).not.toContain('PRIVATE-TAX-123');

    const changedProfile = await request(app)
      .patch('/api/v1/providers/me')
      .set('Authorization', `Bearer ${provider.token}`)
      .send({
        businessName: 'Updated Draft Studio',
        profileDescription: 'Updated draft description',
        experienceYears: 8,
      });

    expect(changedProfile.status).toBe(200);

    const changedDetails = await putDetails(
      provider.token,
      businessDetails('Updated Registered Business', locationId),
    );

    expect(changedDetails.status).toBe(200);

    // The owner sees the draft; public readers still see the approval.
    expect(changedProfile.body.provider.businessName)
      .toBe('Updated Draft Studio');

    const beforeResubmission = await publicViews(
      provider.id,
      serviceId,
      categoryId,
    );

    expectPublicName(
      beforeResubmission,
      'Original Approved Studio',
    );
    expect(beforeResubmission.recommended.profileDescription)
      .toBe('Original public description');
    expect(beforeResubmission.recommended.experienceYears)
      .toBe(3);

    const secondSubmission = await submit(provider.token, []);

    expect(secondSubmission.status).toBe(201);
    expect(await currentProviderStatus(provider))
      .toBe('verified');

    const secondSubmissionId =
      secondSubmission.body.submission.id;

    const adminDetail = await request(app)
      .get(
        `/api/v1/admin/provider-verifications/${secondSubmissionId}`,
      )
      .set('Authorization', `Bearer ${admin.token}`);

    expect(adminDetail.status).toBe(200);
    expect(adminDetail.body.submission.provider.businessName)
      .toBe('Updated Draft Studio');
    expect(adminDetail.body.submission.businessDetails.legalName)
      .toBe('Updated Registered Business');
    expect(adminDetail.body.submission.businessDetailsSource)
      .toBe('submission_snapshot');

    const pendingPublic = await publicViews(
      provider.id,
      serviceId,
      categoryId,
    );

    expectPublicName(
      pendingPublic,
      'Original Approved Studio',
    );

    const secondApproval = await decide(
      admin.token,
      secondSubmissionId,
      { decision: 'approve' },
    );

    expect(secondApproval.status).toBe(200);

    const updatedPublic = await publicViews(
      provider.id,
      serviceId,
      categoryId,
    );

    expectPublicName(updatedPublic, 'Updated Draft Studio');
    expect(updatedPublic.recommended.profileDescription)
      .toBe('Updated draft description');
    expect(updatedPublic.recommended.experienceYears)
      .toBe(8);

    const historicalDetail = await request(app)
      .get(
        `/api/v1/admin/provider-verifications/${firstSubmissionId}`,
      )
      .set('Authorization', `Bearer ${admin.token}`);

    expect(historicalDetail.status).toBe(200);
    expect(historicalDetail.body.submission.provider.businessName)
      .toBe('Original Approved Studio');
    expect(historicalDetail.body.submission.businessDetails.legalName)
      .toBe('Original Registered Business');
  
    const recommendedService = async () => {
      const candidates =
        await recommendationRepository.findRecommendationCandidates({
          categorySlug: 'electrician',
          latitude: -33.8688,
          longitude: 151.2093,
          radiusKm: 10,
          limit: 10,
        });

      return candidates.find((item) => item.serviceId === serviceId);
    };

    expect(await recommendedService()).toBeDefined();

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
      expect(await recommendedService()).toBeUndefined();
    } finally {
      const restored = await request(app)
        .patch(`/api/v1/admin/providers/${provider.id}/status`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ operationalStatus: 'active' });

      expect(restored.status).toBe(200);
    }

    expect(await recommendedService()).toBeDefined();
  });
});