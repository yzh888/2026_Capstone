const request = require('supertest');

const {
  dropTestSchema,
  installTestSchema,
} = require('./helpers/test-schema');

const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');

jest.setTimeout(60_000);

async function registerCustomer() {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name: 'Favorite Snapshot Customer',
      email: 'favorite-snapshot-customer@example.test',
      password: 'a-long-enough-password',
    });

  expect(response.status).toBe(201);
  return response.body.tokens.accessToken;
}

async function listFavorites(token) {
  const response = await request(app)
    .get('/api/v1/favorites')
    .set('Authorization', `Bearer ${token}`);

  expect(response.status).toBe(200);
  expect(response.body.favorites).toHaveLength(1);

  return response.body.favorites[0];
}

describe('favorite provider approved business name', () => {
  beforeAll(async () => {
    await installTestSchema();
  });

  afterAll(async () => {
    await closePool();
    await dropTestSchema();
  });

  it('keeps the approved name during review and switches after approval', async () => {
    const customerToken = await registerCustomer();
    const database = getPool();

    const owner = await database.query(
      `
        INSERT INTO users (email, display_name)
        VALUES ('favorite-provider@example.test', 'Favorite Provider')
        RETURNING id
      `,
    );
    const ownerId = owner.rows[0].id;

    await database.query(
      `
        INSERT INTO user_roles (user_id, role_id)
        SELECT $1, id
        FROM roles
        WHERE code = 'provider'
      `,
      [ownerId],
    );

    const reviewer = await database.query(
      `
        INSERT INTO users (email, display_name)
        VALUES ('favorite-reviewer@example.test', 'Favorite Reviewer')
        RETURNING id
      `,
    );
    const reviewerId = reviewer.rows[0].id;

    const provider = await database.query(
      `
        INSERT INTO providers (
          user_id,
          business_name,
          profile_description,
          experience_years,
          verification_status
        )
        VALUES (
          $1,
          'Approved Studio',
          'Previously approved description',
          3,
          'verified'
        )
        RETURNING id
      `,
      [ownerId],
    );
    const providerId = provider.rows[0].id;

    const location = await database.query(
      `
        INSERT INTO locations (country_code, city)
        VALUES ('AU', 'Sydney')
        RETURNING id
      `,
    );
    const locationId = location.rows[0].id;

    await database.query(
      `
        INSERT INTO provider_business_details (
          provider_id,
          legal_name,
          registered_location_id
        )
        VALUES ($1, 'Approved Legal Name', $2)
      `,
      [providerId, locationId],
    );

    const firstSubmission = await database.query(
      `
        INSERT INTO provider_verification_submissions (
          provider_id,
          status,
          submitted_at,
          reviewed_by_user_id,
          reviewed_at
        )
        VALUES (
          $1,
          'verified',
          NOW() - INTERVAL '2 days',
          $2,
          NOW() - INTERVAL '1 day'
        )
        RETURNING id
      `,
      [providerId, reviewerId],
    );

    await database.query(
      `
        INSERT INTO provider_verification_snapshots (
          submission_id,
          business_name,
          profile_description,
          experience_years,
          entity_type,
          commercial_status,
          legal_name,
          registered_location_id,
          business_details_created_at,
          business_details_updated_at
        )
        VALUES (
          $1,
          'Approved Studio',
          'Previously approved description',
          3,
          'individual',
          'non_merchant',
          'Approved Legal Name',
          $2,
          NOW(),
          NOW()
        )
      `,
      [firstSubmission.rows[0].id, locationId],
    );

    const createdFavorite = await request(app)
      .post(`/api/v1/favorites/${providerId}`)
      .set('Authorization', `Bearer ${customerToken}`);

    expect(createdFavorite.status).toBe(201);

    const initiallyVisible = await listFavorites(customerToken);
    expect(initiallyVisible.providerId).toBe(providerId);
    expect(initiallyVisible.provider.businessName)
      .toBe('Approved Studio');
    expect(initiallyVisible.provider.verificationStatus)
      .toBe('verified');

    await database.query(
      `
        UPDATE providers
        SET business_name = 'Draft Studio'
        WHERE id = $1
      `,
      [providerId],
    );

    const secondSubmission = await database.query(
      `
        INSERT INTO provider_verification_submissions (
          provider_id,
          status
        )
        VALUES ($1, 'pending')
        RETURNING id
      `,
      [providerId],
    );
    const secondSubmissionId = secondSubmission.rows[0].id;

    await database.query(
      `
        INSERT INTO provider_verification_snapshots (
          submission_id,
          business_name,
          profile_description,
          experience_years,
          entity_type,
          commercial_status,
          legal_name,
          registered_location_id,
          business_details_created_at,
          business_details_updated_at
        )
        VALUES (
          $1,
          'Draft Studio',
          'New description awaiting review',
          5,
          'individual',
          'non_merchant',
          'New Legal Name',
          $2,
          NOW(),
          NOW()
        )
      `,
      [secondSubmissionId, locationId],
    );

    const whilePending = await listFavorites(customerToken);
    expect(whilePending.provider.businessName)
      .toBe('Approved Studio');
    expect(whilePending.provider.verificationStatus)
      .toBe('verified');

    await database.query(
      `
        UPDATE provider_verification_submissions
        SET
          status = 'verified',
          reviewed_by_user_id = $2,
          reviewed_at = NOW()
        WHERE id = $1
      `,
      [secondSubmissionId, reviewerId],
    );

    const afterApproval = await listFavorites(customerToken);
    expect(afterApproval.provider.businessName)
      .toBe('Draft Studio');
    expect(afterApproval.provider.verificationStatus)
      .toBe('verified');

    expect(afterApproval.provider.isPubliclySelectable).toBe(true);

    await database.query(
      `UPDATE providers SET operational_status = 'suspended' WHERE id = $1`,
      [providerId],
    );

    try {
      const whileSuspended = await listFavorites(customerToken);

      expect(whileSuspended.id).toBe(initiallyVisible.id);
      expect(whileSuspended.providerId).toBe(providerId);
      expect(whileSuspended.provider.businessName).toBe('Draft Studio');
      expect(whileSuspended.provider.verificationStatus).toBe('verified');
      expect(whileSuspended.provider.isPubliclySelectable).toBe(false);

      const publicDetail = await request(app)
        .get(`/api/v1/providers/${providerId}`);
      expect(publicDetail.status).toBe(404);
    } finally {
      await database.query(
        `UPDATE providers SET operational_status = 'active' WHERE id = $1`,
        [providerId],
      );
    }

    const afterRestoration = await listFavorites(customerToken);
    expect(afterRestoration.id).toBe(initiallyVisible.id);
    expect(afterRestoration.provider.isPubliclySelectable).toBe(true);
  });
});