const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'marketplace-test-access-secret-32-characters-minimum';
process.env.JWT_REFRESH_SECRET = 'marketplace-test-refresh-secret-different-minimum';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.JWT_REFRESH_EXPIRES_IN = '7d';

const testSchema = `workshop_ai_api_test_${process.pid}_${Date.now()}`.toLowerCase();
process.env.DB_SCHEMA = testSchema;

const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');

jest.setTimeout(60_000);

let databaseClient;
let category;
let location;
let service;
let draftService;
let serviceArea;
let availability;
let serviceRequest;
let quote;
let booking;
let conversation;
let review;

const actors = {};

function authorization(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

function getAdminDatabaseConfig() {
  const config = { ...getDatabaseConfig() };
  delete config.options;
  return config;
}

async function installTestSchema() {
  databaseClient = new Client(getAdminDatabaseConfig());
  await databaseClient.connect();
  await databaseClient.query(`CREATE SCHEMA "${testSchema}"`);
  await databaseClient.query(`SET search_path TO "${testSchema}", public`);

  const migrationDirectory = path.resolve(__dirname, '../database/migrations');
  const migrations = fs
    .readdirSync(migrationDirectory)
    .filter((filename) => /^\d{3}_[a-z0-9_]+\.sql$/.test(filename))
    .sort();

  for (const filename of migrations) {
    await databaseClient.query(
      fs.readFileSync(path.join(migrationDirectory, filename), 'utf8'),
    );
  }
  await databaseClient.query(fs.readFileSync(
    path.resolve(__dirname, '../database/seeds/001_roles_and_categories.sql'),
    'utf8',
  ));
}

async function registerActor(key, name) {
  const password = `${name.replace(/\s/g, '-')}-Secure-Password-42`;
  const response = await request(app).post('/api/v1/auth/register').send({
    name,
    email: `${key}@example.test`,
    password,
  });
  expect(response.status).toBe(201);
  actors[key] = {
    accessToken: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
    user: response.body.user,
    password,
  };
}

async function makeProvider(key, businessName) {
  const creation = await request(app)
    .post('/api/v1/providers')
    .set(authorization(actors[key]))
    .send({ businessName, experienceYears: 5 });
  expect(creation.status).toBe(201);
  actors[key].provider = creation.body.provider;

  const refresh = await request(app).post('/api/v1/auth/refresh').send({
    refreshToken: actors[key].refreshToken,
  });
  expect(refresh.status).toBe(200);
  actors[key].accessToken = refresh.body.tokens.accessToken;
  actors[key].refreshToken = refresh.body.tokens.refreshToken;
}

beforeAll(async () => {
  await installTestSchema();
  category = (await databaseClient.query(
    `SELECT id, name, slug FROM categories WHERE slug = 'electrician'`,
  )).rows[0];

  await registerActor('customer', 'Primary Customer');
  await registerActor('other', 'Unrelated Customer');
  await registerActor('providerOne', 'First Provider');
  await registerActor('providerTwo', 'Second Provider');
  await registerActor('admin', 'Marketplace Admin');

  await makeProvider('providerOne', 'First Electrical Services');
  await makeProvider('providerTwo', 'Second Electrical Services');

  await databaseClient.query(
    `
      INSERT INTO user_roles (user_id, role_id)
      SELECT $1, id FROM roles WHERE code = 'admin'
      ON CONFLICT DO NOTHING
    `,
    [actors.admin.user.id],
  );
  const adminLogin = await request(app).post('/api/v1/auth/login').send({
    email: 'admin@example.test',
    password: actors.admin.password,
  });
  expect(adminLogin.status).toBe(200);
  actors.admin.accessToken = adminLogin.body.tokens.accessToken;
});

afterAll(async () => {
  await closePool();
  if (databaseClient) {
    await databaseClient.query('SET search_path TO public');
    await databaseClient.query(`DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`);
    await databaseClient.end();
  }
});

describe('Backend API V1 marketplace flow', () => {
  test('1. lists and retrieves seeded categories with pagination', async () => {
    const list = await request(app).get('/api/v1/categories?page=1&limit=3&active=true');
    expect(list.status).toBe(200);
    expect(list.body.categories).toHaveLength(3);
    expect(list.body.pagination).toMatchObject({ page: 1, limit: 3, total: 6, totalPages: 2 });

    const invalidPagination = await request(app).get('/api/v1/categories?page=0');
    expect(invalidPagination.status).toBe(400);

    const detail = await request(app).get(`/api/v1/categories/${category.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.category.slug).toBe('electrician');

    const invalidId = await request(app).get('/api/v1/categories/not-a-uuid');
    expect(invalidId.status).toBe(400);
  });

  test('2. customers cannot create public locations and providers can', async () => {
    const locationInput = {
      countryCode: 'au',
      city: 'Sydney',
      district: 'Parramatta',
      // Providers may not publish address text on a shared location.
      latitude: -33.815,
      longitude: 151.001,
    };

    const customerDenied =
      await request(app)
        .post('/api/v1/locations')
        .set(
          authorization(
            actors.customer,
          ),
        )
        .send(locationInput);

    expect(customerDenied.status)
      .toBe(403);

    expect(customerDenied.body.error)
      .toMatchObject({
        code: 'FORBIDDEN',
      });

    const providerCreated =
      await request(app)
        .post('/api/v1/locations')
        .set(
          authorization(
            actors.providerOne,
          ),
        )
        .send(locationInput);

    expect(providerCreated.status)
      .toBe(201);

    expect(
      providerCreated.body.location,
    ).toMatchObject({
      countryCode: 'AU',
      city: 'Sydney',
      district: 'Parramatta',
    });

    location =
      providerCreated.body.location;
  },
);

  test('3. locations can be listed and retrieved publicly', async () => {
    const list = await request(app).get('/api/v1/locations?countryCode=AU&city=Sydney');
    expect(list.status).toBe(200);
    expect(list.body.locations[0].id).toBe(location.id);

    const detail = await request(app).get(`/api/v1/locations/${location.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.location.district).toBe('Parramatta');
  });

  test('4. location updates are admin-only', async () => {
    const denied = await request(app)
      .patch(`/api/v1/locations/${location.id}`)
      .set(authorization(actors.customer))
      .send({ district: 'Sydney CBD' });
    expect(denied.status).toBe(403);

    const updated = await request(app)
      .patch(`/api/v1/locations/${location.id}`)
      .set(authorization(actors.admin))
      .send({ address: '2 Updated Street' });
    expect(updated.status).toBe(200);
    expect(updated.body.location.address).toBe('2 Updated Street');
  });

  test('5. customers cannot create provider services', async () => {
    const response = await request(app)
      .post('/api/v1/services')
      .set(authorization(actors.customer))
      .send({
        categoryId: category.id,
        title: 'Forbidden Service',
        description: 'Must not be created.',
        priceMinor: 1000,
        status: 'active',
      });
    expect(response.status).toBe(403);

    const invalidMoney = await request(app)
      .post('/api/v1/services')
      .set(authorization(actors.providerOne))
      .send({
        categoryId: category.id,
        title: 'Invalid Price',
        description: 'Negative values are rejected before PostgreSQL.',
        priceMinor: -1,
        status: 'active',
      });
    expect(invalidMoney.status).toBe(400);

    const invalidCurrency = await request(app)
      .post('/api/v1/services')
      .set(authorization(actors.providerOne))
      .send({
        categoryId: category.id,
        title: 'Invalid Currency',
        description: 'Non-letter currency codes are rejected.',
        priceMinor: 1000,
        currency: '1A$',
        status: 'active',
      });
    expect(invalidCurrency.status).toBe(400);
  });

  test('6. a provider creates an active service', async () => {
    const response = await request(app)
      .post('/api/v1/services')
      .set(authorization(actors.providerOne))
      .send({
        categoryId: category.id,
        title: 'Residential Electrical Repair',
        description: 'Safe residential electrical repairs.',
        priceMinor: 12500,
        currency: 'aud',
        skills: ['switchboards', 'fault finding'],
        status: 'active',
        pricing: {
          priceKind: 'fixed',
          unit: 'job',
          inclusions: { labor: true, materials: false, tax: true, travel: true },
        },
      });
    expect(response.status).toBe(201);
    expect(response.body.service).toMatchObject({
      providerId: actors.providerOne.provider.id,
      currency: 'AUD',
      status: 'active',
    });
    service = response.body.service;

    const declaration = await request(app)
      .get(`/api/v1/pricing-declarations/service/${service.id}`)
      .set(authorization(actors.providerOne));
    expect(declaration.status).toBe(200);
    expect(declaration.body.pricing).toMatchObject({
      amount_minor: '12500',
      currency: 'AUD',
      review_status: 'pending',
      details: {
        basis: { price_kind: 'fixed', unit: 'job', quantity: '1' },
        scope: {
          inclusions: { labor: 'included', materials: 'excluded', tax: 'included', travel: 'included' },
        },
      },
    });
  });

  test('7. service listing filters and public detail work', async () => {
    const list = await request(app).get(
      `/api/v1/services?categoryId=${category.id}&providerId=${actors.providerOne.provider.id}&status=active`,
    );
    expect(list.status).toBe(200);
    expect(list.body.services.map((item) => item.id)).toContain(service.id);

    const detail = await request(app).get(`/api/v1/services/${service.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.service.title).toBe('Residential Electrical Repair');

    const providerDetail = await request(app).get(`/api/v1/providers/${actors.providerOne.provider.id}`);
    expect(providerDetail.status).toBe(200);

    const draftCreation = await request(app)
      .post('/api/v1/services')
      .set(authorization(actors.providerOne))
      .send({
        categoryId: category.id,
        title: 'Unpublished Electrical Service',
        description: 'This draft must remain private to its owner and administrators.',
        priceMinor: 9900,
        currency: 'AUD',
        status: 'draft',
      });
    expect(draftCreation.status).toBe(201);
    draftService = draftCreation.body.service;

    const anonymousDraftList = await request(app).get('/api/v1/services?status=draft');
    expect(anonymousDraftList.status).toBe(401);

    const customerDraftList = await request(app)
      .get('/api/v1/services?status=draft')
      .set(authorization(actors.customer));
    expect(customerDraftList.status).toBe(403);

    const ownerDraftList = await request(app)
      .get('/api/v1/services?status=draft')
      .set(authorization(actors.providerOne));
    expect(ownerDraftList.status).toBe(200);
    expect(ownerDraftList.body.services.map((item) => item.id)).toContain(draftService.id);

    const anonymousDraftDetail = await request(app).get(`/api/v1/services/${draftService.id}`);
    expect(anonymousDraftDetail.status).toBe(404);

    const otherProviderDraftDetail = await request(app)
      .get(`/api/v1/services/${draftService.id}`)
      .set(authorization(actors.providerTwo));
    expect(otherProviderDraftDetail.status).toBe(404);

    const ownerDraftDetail = await request(app)
      .get(`/api/v1/services/${draftService.id}`)
      .set(authorization(actors.providerOne));
    expect(ownerDraftDetail.status).toBe(200);

    const invalidOptionalToken = await request(app)
      .get(`/api/v1/services/${service.id}`)
      .set('Authorization', 'Bearer invalid-token');
    expect(invalidOptionalToken.status).toBe(401);
  });

  test('7a. operational suspension hides active services but preserves authorized history', async () => {
    const providerId = actors.providerOne.provider.id;

    const suspended = await request(app)
      .patch(`/api/v1/admin/providers/${providerId}/status`)
      .set(authorization(actors.admin))
      .send({ operationalStatus: 'suspended' });

    expect(suspended.status).toBe(200);

    try {
      const publicList = await request(app)
        .get('/api/v1/services')
        .query({
          categoryId: category.id,
          providerId,
          status: 'active',
        });
      expect(publicList.status).toBe(200);
      expect(publicList.body.services).toEqual([]);
      expect(publicList.body.pagination.total).toBe(0);

      const anonymousDetail = await request(app)
        .get(`/api/v1/services/${service.id}`);
      expect(anonymousDetail.status).toBe(404);

      const customerDetail = await request(app)
        .get(`/api/v1/services/${service.id}`)
        .set(authorization(actors.customer));
      expect(customerDetail.status).toBe(404);

      const ownerDetail = await request(app)
        .get(`/api/v1/services/${service.id}`)
        .set(authorization(actors.providerOne));
      expect(ownerDetail.status).toBe(200);

      const adminDetail = await request(app)
        .get(`/api/v1/services/${service.id}`)
        .set(authorization(actors.admin));
      expect(adminDetail.status).toBe(200);

      const ownerDraftList = await request(app)
        .get('/api/v1/services')
        .set(authorization(actors.providerOne))
        .query({ status: 'draft' });
      expect(ownerDraftList.status).toBe(200);
      expect(ownerDraftList.body.services.map((item) => item.id))
        .toContain(draftService.id);
    } finally {
      const restored = await request(app)
        .patch(`/api/v1/admin/providers/${providerId}/status`)
        .set(authorization(actors.admin))
        .send({ operationalStatus: 'active' });

      expect(restored.status).toBe(200);
    }

    const publicAgain = await request(app)
      .get(`/api/v1/services/${service.id}`);
    expect(publicAgain.status).toBe(200);
  });

  test('8. provider updates an owned service; another provider is denied', async () => {
    const updated = await request(app)
      .patch(`/api/v1/services/${service.id}`)
      .set(authorization(actors.providerOne))
      .send({
        priceMinor: 13000,
        pricing: {
          priceKind: 'fixed',
          unit: 'job',
          inclusions: { labor: true, materials: false, tax: true, travel: true },
        },
      });
    expect(updated.status).toBe(200);
    expect(updated.body.service.priceMinor).toBe(13000);
    service = updated.body.service;

    const denied = await request(app)
      .patch(`/api/v1/services/${service.id}`)
      .set(authorization(actors.providerTwo))
      .send({ priceMinor: 1 });
    expect(denied.status).toBe(403);
  });

  test('9. provider creates and lists a service area', async () => {
    const creation = await request(app)
      .post(`/api/v1/providers/${actors.providerOne.provider.id}/service-areas`)
      .set(authorization(actors.providerOne))
      .send({ locationId: location.id, radiusKm: 25.5 });
    expect(creation.status).toBe(201);
    serviceArea = creation.body.serviceArea;

    const list = await request(app).get(
      `/api/v1/providers/${actors.providerOne.provider.id}/service-areas`,
    );
    expect(list.status).toBe(200);
    expect(list.body.serviceAreas[0]).toMatchObject({ id: serviceArea.id, radiusKm: 25.5 });
  });

  test('10. provider manages only their own service area', async () => {
    const denied = await request(app)
      .patch(`/api/v1/provider-service-areas/${serviceArea.id}`)
      .set(authorization(actors.providerTwo))
      .send({ radiusKm: 5 });
    expect(denied.status).toBe(403);

    const updated = await request(app)
      .patch(`/api/v1/provider-service-areas/${serviceArea.id}`)
      .set(authorization(actors.providerOne))
      .send({ radiusKm: 30 });
    expect(updated.status).toBe(200);
    expect(updated.body.serviceArea.radiusKm).toBe(30);
  });

  test('11. provider creates and publicly lists availability', async () => {
    const missingTimezone = await request(app)
      .post(`/api/v1/providers/${actors.providerOne.provider.id}/availability`)
      .set(authorization(actors.providerOne))
      .send({ dayOfWeek: 1, startTime: '09:00', endTime: '17:00' });
    expect(missingTimezone.status).toBe(400);

    const invalidTimezone = await request(app)
      .post(`/api/v1/providers/${actors.providerOne.provider.id}/availability`)
      .set(authorization(actors.providerOne))
      .send({
        dayOfWeek: 1,
        startTime: '09:00',
        endTime: '17:00',
        timezone: 'Not/A_Timezone',
        validFrom: '2026-09-01',
      });
    expect(invalidTimezone.status).toBe(400);

    const invalidDate = await request(app)
      .post(`/api/v1/providers/${actors.providerOne.provider.id}/availability`)
      .set(authorization(actors.providerOne))
      .send({
        dayOfWeek: 1,
        startTime: '09:00',
        endTime: '17:00',
        timezone: 'Australia/Sydney',
        validFrom: '2026-02-31',
      });
    expect(invalidDate.status).toBe(400);

    const creation = await request(app)
      .post(`/api/v1/providers/${actors.providerOne.provider.id}/availability`)
      .set(authorization(actors.providerOne))
      .send({
        dayOfWeek: 1,
        startTime: '09:00',
        endTime: '17:00',
        timezone: 'Australia/Sydney',
        validFrom: '2026-09-01',
        isAvailable: true,
      });
    expect(creation.status).toBe(201);
    availability = creation.body.availability;

    const list = await request(app).get(
      `/api/v1/providers/${actors.providerOne.provider.id}/availability?available=true`,
    );
    expect(list.status).toBe(200);
    expect(list.body.availability[0].id).toBe(availability.id);
  });

  test('12. provider manages only their own availability', async () => {
    const denied = await request(app)
      .patch(`/api/v1/availability/${availability.id}`)
      .set(authorization(actors.providerTwo))
      .send({ endTime: '16:00' });
    expect(denied.status).toBe(403);

    const updated = await request(app)
      .patch(`/api/v1/availability/${availability.id}`)
      .set(authorization(actors.providerOne))
      .send({ endTime: '16:00' });
    expect(updated.status).toBe(200);
    expect(updated.body.availability.endTime).toMatch(/^16:00/);
  });

  test('12a. suspension hides public service areas and availability without deleting them', async () => {
    const providerId = actors.providerOne.provider.id;
    const areasUrl = `/api/v1/providers/${providerId}/service-areas`;
    const availabilityUrl = `/api/v1/providers/${providerId}/availability?available=true`;

    const areasBefore = await request(app).get(areasUrl);
    const availabilityBefore = await request(app).get(availabilityUrl);
    expect(areasBefore.status).toBe(200);
    expect(areasBefore.body.serviceAreas.map((item) => item.id)).toContain(serviceArea.id);
    expect(availabilityBefore.status).toBe(200);
    expect(availabilityBefore.body.availability.map((item) => item.id)).toContain(availability.id);

    const suspended = await request(app)
      .patch(`/api/v1/admin/providers/${providerId}/status`)
      .set(authorization(actors.admin))
      .send({ operationalStatus: 'suspended' });
    expect(suspended.status).toBe(200);

    try {
      const areasWhileSuspended = await request(app).get(areasUrl);
      const availabilityWhileSuspended = await request(app).get(availabilityUrl);

      expect(areasWhileSuspended.status).toBe(404);
      expect(areasWhileSuspended.body.error.code).toBe('PROVIDER_NOT_FOUND');
      expect(availabilityWhileSuspended.status).toBe(404);
      expect(availabilityWhileSuspended.body.error.code).toBe('PROVIDER_NOT_FOUND');
    } finally {
      const restored = await request(app)
        .patch(`/api/v1/admin/providers/${providerId}/status`)
        .set(authorization(actors.admin))
        .send({ operationalStatus: 'active' });
      expect(restored.status).toBe(200);
    }

    const areasAfter = await request(app).get(areasUrl);
    const availabilityAfter = await request(app).get(availabilityUrl);
    expect(areasAfter.status).toBe(200);
    expect(areasAfter.body.serviceAreas.map((item) => item.id)).toContain(serviceArea.id);
    expect(availabilityAfter.status).toBe(200);
    expect(availabilityAfter.body.availability.map((item) => item.id)).toContain(availability.id);
  });

  test('13. customer creates a request while rawQuery remains exact', async () => {
    const blankQuery = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send({ rawQuery: '   ', locationId: location.id });
    expect(blankQuery.status).toBe(400);

    const rawQuery = '  Need a careful electrician exactly as typed!  ';
    const response = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send({
        rawQuery,
        description: 'Repair a recurring circuit fault.',
        categoryId: category.id,
        locationId: location.id,
        // Week 7: requests are addressed to the provider the customer picked.
        providerId: actors.providerOne.provider.id,
        serviceId: service.id,
        budgetMinMinor: 10000,
        budgetMaxMinor: 20000,
        currency: 'AUD',
        preferredStartAt: '2030-01-14T09:00:00+11:00',
        preferredEndAt: '2030-01-14T12:00:00+11:00',
        urgency: 'normal',
      });
    expect(response.status).toBe(201);
    expect(response.body.serviceRequest.rawQuery).toBe(rawQuery);
    serviceRequest = response.body.serviceRequest;
  });

  test('14. customer lists, retrieves, and updates their request', async () => {
    const list = await request(app)
      .get('/api/v1/service-requests?status=open')
      .set(authorization(actors.customer));
    expect(list.status).toBe(200);
    expect(list.body.serviceRequests[0].id).toBe(serviceRequest.id);

    const detail = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}`)
      .set(authorization(actors.customer));
    expect(detail.status).toBe(200);

    const updated = await request(app)
      .patch(`/api/v1/service-requests/${serviceRequest.id}`)
      .set(authorization(actors.customer))
      .send({ description: 'Updated customer description.' });
    expect(updated.status).toBe(200);
    expect(updated.body.serviceRequest.description).toBe('Updated customer description.');
  });

  test('15. unrelated customer cannot access or modify the request', async () => {
    const detail = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}`)
      .set(authorization(actors.other));
    expect(detail.status).toBe(403);

    const update = await request(app)
      .patch(`/api/v1/service-requests/${serviceRequest.id}`)
      .set(authorization(actors.other))
      .send({ description: 'Unauthorized.' });
    expect(update.status).toBe(403);
  });

  test('16. provider discovery lists open requests without customer identity', async () => {
    const response = await request(app)
      .get('/api/v1/service-requests')
      .set(authorization(actors.providerOne));
    expect(response.status).toBe(200);
    expect(response.body.serviceRequests[0].id).toBe(serviceRequest.id);
    expect(response.body.serviceRequests[0]).not.toHaveProperty('customerId');
  });

  test('17. customers cannot create quotes; providers can', async () => {
    const denied = await request(app)
      .post(`/api/v1/service-requests/${serviceRequest.id}/quotes`)
      .set(authorization(actors.customer))
      .send({ amountMinor: 15000, currency: 'AUD' });
    expect(denied.status).toBe(403);

    const created = await request(app)
      .post(`/api/v1/service-requests/${serviceRequest.id}/quotes`)
      .set(authorization(actors.providerOne))
      .send({
        serviceId: service.id,
        amountMinor: 15000,
        currency: 'AUD',
        message: 'Includes diagnosis and repair.',
        proposedStartAt: '2030-01-14T09:00:00+11:00',
        proposedEndAt: '2030-01-14T11:00:00+11:00',
        expiresAt: '2030-01-01T00:00:00Z',
      });
    expect(created.status).toBe(201);
    quote = created.body.quote;

    const inherited = await request(app)
      .get(`/api/v1/pricing-declarations/quote/${quote.id}`)
      .set(authorization(actors.providerOne));
    expect(inherited.status).toBe(200);
    expect(inherited.body.pricing).toMatchObject({
      amount_minor: '15000',
      currency: 'AUD',
      review_status: 'pending',
      details: {
        basis: { price_kind: 'fixed', unit: 'job', quantity: '1' },
      },
    });
  });

  test('18. provider updates their pending quote', async () => {
    const response = await request(app)
      .patch(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.providerOne))
      .send({ amountMinor: 14500 });
    expect(response.status).toBe(200);
    expect(response.body.quote.amountMinor).toBe(14500);
    quote = response.body.quote;
  });

  test('19. owner views quotes; unrelated customer is denied', async () => {
    const list = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}/quotes`)
      .set(authorization(actors.customer));
    expect(list.status).toBe(200);
    expect(list.body.quotes[0].id).toBe(quote.id);

    const detail = await request(app)
      .get(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.customer));
    expect(detail.status).toBe(200);

    const denied = await request(app)
      .get(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.other));
    expect(denied.status).toBe(403);
  });

  test('20. request owner accepts the quote', async () => {
    const response = await request(app)
      .patch(`/api/v1/quotes/${quote.id}`)
      .set(authorization(actors.customer))
      .send({ status: 'accepted' });
    expect(response.status).toBe(200);
    expect(response.body.quote.status).toBe('accepted');
    quote = response.body.quote;
  });

  test('21. customer creates a booking at the quoted time and it is confirmed straight away', async () => {
    const response = await request(app)
      .post('/api/v1/bookings')
      .set(authorization(actors.customer))
      .send({
        quoteId: quote.id,
        locationId: location.id,
        startsAt: '2030-01-14T09:00:00+11:00',
        endsAt: '2030-01-14T11:00:00+11:00',
      });
    expect(response.status).toBe(201);
    expect(response.body.booking).toMatchObject({
      customerId: actors.customer.user.id,
      providerId: actors.providerOne.provider.id,
      agreedPriceMinor: 14500,
      // The time matches the accepted quote, so no provider confirmation is needed.
      status: 'confirmed',
    });
    booking = response.body.booking;
  });

  test('22. customer and provider can list/get the booking; unrelated user is denied', async () => {
    const customerList = await request(app)
      .get('/api/v1/bookings')
      .set(authorization(actors.customer));
    expect(customerList.status).toBe(200);
    expect(customerList.body.bookings[0].id).toBe(booking.id);

    const providerList = await request(app)
      .get('/api/v1/bookings')
      .set(authorization(actors.providerOne));
    expect(providerList.status).toBe(200);
    expect(providerList.body.bookings[0].id).toBe(booking.id);

    const detail = await request(app)
      .get(`/api/v1/bookings/${booking.id}`)
      .set(authorization(actors.providerOne));
    expect(detail.status).toBe(200);

    const denied = await request(app)
      .get(`/api/v1/bookings/${booking.id}`)
      .set(authorization(actors.other));
    expect(denied.status).toBe(403);
  });

  test('23. provider advances the booking through safe transitions', async () => {
    const unpaidStart = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set(authorization(actors.providerOne))
      .send({ status: 'in_progress' });
    expect(unpaidStart.status).toBe(409);
    expect(unpaidStart.body.error.code).toBe('BOOKING_PAYMENT_REQUIRED');

    const createdPayment = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payments`)
      .set(authorization(actors.customer))
      .send({});
    expect(createdPayment.status).toBe(201);
    const paid = await request(app)
      .post(`/api/v1/payments/${createdPayment.body.payment.id}/confirm`)
      .set(authorization(actors.customer));
    expect(paid.status).toBe(200);

    for (const status of ['in_progress', 'completed']) {
      const response = await request(app)
        .patch(`/api/v1/bookings/${booking.id}`)
        .set(authorization(actors.providerOne))
        .send({ status });
      expect(response.status).toBe(200);
      expect(response.body.booking.status).toBe(status);
      booking = response.body.booking;
    }
  });

  test('24. favorites support add, duplicate prevention, list, and remove', async () => {
    const created = await request(app)
      .post(`/api/v1/favorites/${actors.providerOne.provider.id}`)
      .set(authorization(actors.customer));
    expect(created.status).toBe(201);

    const duplicate = await request(app)
      .post(`/api/v1/favorites/${actors.providerOne.provider.id}`)
      .set(authorization(actors.customer));
    expect(duplicate.status).toBe(409);

    const list = await request(app)
      .get('/api/v1/favorites')
      .set(authorization(actors.customer));
    expect(list.status).toBe(200);
    expect(list.body.favorites[0].providerId).toBe(actors.providerOne.provider.id);

    const removed = await request(app)
      .delete(`/api/v1/favorites/${actors.providerOne.provider.id}`)
      .set(authorization(actors.customer));
    expect(removed.status).toBe(200);
  });

  test('25. customer creates and lists a booking-linked conversation', async () => {
    const created = await request(app)
      .post('/api/v1/conversations')
      .set(authorization(actors.customer))
      .send({
        providerId: actors.providerOne.provider.id,
        serviceRequestId: serviceRequest.id,
        bookingId: booking.id,
      });
    expect(created.status).toBe(201);
    conversation = created.body.conversation;

    const customerList = await request(app)
      .get('/api/v1/conversations')
      .set(authorization(actors.customer));
    expect(customerList.status).toBe(200);
    expect(customerList.body.conversations[0].id).toBe(conversation.id);

    const providerList = await request(app)
      .get('/api/v1/conversations')
      .set(authorization(actors.providerOne));
    expect(providerList.status).toBe(200);
    expect(providerList.body.conversations[0].id).toBe(conversation.id);
  });

  test('26. participants send/read messages; unrelated users are denied', async () => {
    const sent = await request(app)
      .post(`/api/v1/conversations/${conversation.id}/messages`)
      .set(authorization(actors.providerOne))
      .send({ body: 'Your booking is complete.' });
    expect(sent.status).toBe(201);

    const messages = await request(app)
      .get(`/api/v1/conversations/${conversation.id}/messages`)
      .set(authorization(actors.customer));
    expect(messages.status).toBe(200);
    expect(messages.body.messages[0].body).toBe('Your booking is complete.');

    const denied = await request(app)
      .post(`/api/v1/conversations/${conversation.id}/messages`)
      .set(authorization(actors.other))
      .send({ body: 'Unauthorized message.' });
    expect(denied.status).toBe(403);
  });

  test('27. unrelated customer cannot review; booking customer can', async () => {
    const body = {
      overallRating: 5,
      serviceQualityRating: 5,
      communicationRating: 4,
      priceSatisfactionRating: 4,
      punctualityRating: 5,
      reviewText: 'Excellent electrical work.',
    };
    const denied = await request(app)
      .post(`/api/v1/bookings/${booking.id}/reviews`)
      .set(authorization(actors.other))
      .send(body);
    expect(denied.status).toBe(403);

    const created = await request(app)
      .post(`/api/v1/bookings/${booking.id}/reviews`)
      .set(authorization(actors.customer))
      .send(body);
    expect(created.status).toBe(201);
    review = created.body.review;
  });

  test('28. public provider review listing reflects the real booking review', async () => {
    const list = await request(app).get(
      `/api/v1/providers/${actors.providerOne.provider.id}/reviews`,
    );
    expect(list.status).toBe(200);
    expect(list.body.reviews[0].id).toBe(review.id);

    const provider = await databaseClient.query(
      'SELECT rating_average, rating_count FROM providers WHERE id = $1',
      [actors.providerOne.provider.id],
    );
    expect(Number(provider.rows[0].rating_average)).toBe(5);
    expect(provider.rows[0].rating_count).toBe(1);
  });

  test('29. payment records remain visible to both booking participants', async () => {
    const customerList = await request(app)
      .get('/api/v1/payments?status=succeeded')
      .set(authorization(actors.customer));
    expect(customerList.status).toBe(200);
    expect(customerList.body.payments).toHaveLength(1);
    expect(customerList.body.payments[0]).toMatchObject({
      amountMinor: 14500, currency: 'AUD', status: 'succeeded',
    });

    const providerList = await request(app)
      .get('/api/v1/payments')
      .set(authorization(actors.providerOne));
    expect(providerList.status).toBe(200);
    expect(providerList.body.payments).toHaveLength(1);
  });

  test('30. user lists and reads only their own notifications', async () => {
    const list = await request(app)
      .get('/api/v1/notifications?unread=true')
      .set(authorization(actors.customer));
    expect(list.status).toBe(200);
    expect(list.body.notifications.length).toBeGreaterThan(0);
    const ownNotification = list.body.notifications[0];

    const read = await request(app)
      .patch(`/api/v1/notifications/${ownNotification.id}/read`)
      .set(authorization(actors.customer));
    expect(read.status).toBe(200);
    expect(read.body.notification.readAt).not.toBeNull();

    const providerNotification = await databaseClient.query(
      'SELECT id FROM notifications WHERE user_id = $1 ORDER BY created_at LIMIT 1',
      [actors.providerOne.user.id],
    );
    const denied = await request(app)
      .patch(`/api/v1/notifications/${providerNotification.rows[0].id}/read`)
      .set(authorization(actors.customer));
    expect(denied.status).toBe(404);
  });

  test('31. required interaction events were logged without recommendation behavior', async () => {
    const result = await databaseClient.query(
      'SELECT DISTINCT interaction_type FROM user_interactions ORDER BY interaction_type',
    );
    expect(result.rows.map((row) => row.interaction_type)).toEqual(expect.arrayContaining([
      'accept_quote',
      'booking',
      'favorite_provider',
      'request_quote',
      'review',
      'view_provider',
      'view_service',
    ]));
    expect((await databaseClient.query('SELECT COUNT(*)::int AS count FROM recommendation_logs')).rows[0].count)
      .toBe(0);
  });

  test('32. provider can remove availability and service area and deactivate a service', async () => {
    const availabilityRemoval = await request(app)
      .delete(`/api/v1/availability/${availability.id}`)
      .set(authorization(actors.providerOne));
    expect(availabilityRemoval.status).toBe(200);

    const areaRemoval = await request(app)
      .delete(`/api/v1/provider-service-areas/${serviceArea.id}`)
      .set(authorization(actors.providerOne));
    expect(areaRemoval.status).toBe(200);

    const serviceRemoval = await request(app)
      .delete(`/api/v1/services/${service.id}`)
      .set(authorization(actors.providerOne));
    expect(serviceRemoval.status).toBe(200);
    expect(serviceRemoval.body.service.status).toBe('inactive');

    const hiddenInactiveService = await request(app).get(`/api/v1/services/${service.id}`);
    expect(hiddenInactiveService.status).toBe(404);

    const ownerInactiveService = await request(app)
      .get(`/api/v1/services/${service.id}`)
      .set(authorization(actors.providerOne));
    expect(ownerInactiveService.status).toBe(200);
  });

  test('33. operating suspension blocks new public opportunities but permits closing them', async () => {
    const providerId = actors.providerOne.provider.id;
    const providerAuth = authorization(actors.providerOne);
    const adminAuth = authorization(actors.admin);

    const activeService = await request(app)
      .post('/api/v1/services')
      .set(providerAuth)
      .send({
        categoryId: category.id,
        title: 'Suspension Guard Active Service',
        description: 'A listing created before operating suspension.',
        priceMinor: 8000,
        status: 'active',
      });
    expect(activeService.status).toBe(201);

    const existingArea = await request(app)
      .post(`/api/v1/providers/${providerId}/service-areas`)
      .set(providerAuth)
      .send({ locationId: location.id, radiusKm: 5 });
    expect(existingArea.status).toBe(201);

    const spareLocation = await request(app)
      .post('/api/v1/locations')
      .set(providerAuth)
      .send({
        countryCode: 'AU',
        city: 'Sydney',
        district: 'Suspension Guard Test Location',
        // A service area requires a location with coordinates.
        latitude: -33.87,
        longitude: 151.21,
      });
    expect(spareLocation.status).toBe(201);

    const existingAvailability = await request(app)
      .post(`/api/v1/providers/${providerId}/availability`)
      .set(providerAuth)
      .send({
        dayOfWeek: 3,
        startTime: '10:00',
        endTime: '11:00',
        timezone: 'Australia/Sydney',
        isAvailable: true,
      });
    expect(existingAvailability.status).toBe(201);

    const suspended = await request(app)
      .patch(`/api/v1/admin/providers/${providerId}/status`)
      .set(adminAuth)
      .send({ operationalStatus: 'suspended' });
    expect(suspended.status).toBe(200);

    let disabledAvailability;

    try {
      const newActiveService = await request(app)
        .post('/api/v1/services')
        .set(providerAuth)
        .send({
          categoryId: category.id,
          title: 'Blocked While Suspended',
          description: 'This listing must not be inserted.',
          priceMinor: 9000,
          status: 'active',
        });
      expect(newActiveService.status).toBe(409);
      expect(newActiveService.body.error.code).toBe('PROVIDER_SUSPENDED');

      const savedDraft = await request(app)
        .post('/api/v1/services')
        .set(providerAuth)
        .send({
          categoryId: category.id,
          title: 'Suspended Provider Draft',
          description: 'Unpublished work may be saved.',
          priceMinor: 9000,
          status: 'draft',
        });
      expect(savedDraft.status).toBe(201);
      expect(savedDraft.body.service.status).toBe('draft');

      const publishDraft = await request(app)
        .patch(`/api/v1/services/${savedDraft.body.service.id}`)
        .set(providerAuth)
        .send({ status: 'active' });
      expect(publishDraft.status).toBe(409);
      expect(publishDraft.body.error.code).toBe('PROVIDER_SUSPENDED');

      const editActive = await request(app)
        .patch(`/api/v1/services/${activeService.body.service.id}`)
        .set(providerAuth)
        .send({ priceMinor: 9500 });
      expect(editActive.status).toBe(409);
      expect(editActive.body.error.code).toBe('PROVIDER_SUSPENDED');

      const adminPublish = await request(app)
        .patch(`/api/v1/services/${service.id}`)
        .set(adminAuth)
        .send({ status: 'active' });
      expect(adminPublish.status).toBe(409);
      expect(adminPublish.body.error.code).toBe('PROVIDER_SUSPENDED');

      const newArea = await request(app)
        .post(`/api/v1/providers/${providerId}/service-areas`)
        .set(providerAuth)
        .send({ locationId: spareLocation.body.location.id, radiusKm: 5 });
      expect(newArea.status).toBe(409);
      expect(newArea.body.error.code).toBe('PROVIDER_SUSPENDED');

      const expandArea = await request(app)
        .patch(`/api/v1/provider-service-areas/${existingArea.body.serviceArea.id}`)
        .set(providerAuth)
        .send({ radiusKm: 10 });
      expect(expandArea.status).toBe(409);
      expect(expandArea.body.error.code).toBe('PROVIDER_SUSPENDED');

      const shrinkArea = await request(app)
        .patch(`/api/v1/provider-service-areas/${existingArea.body.serviceArea.id}`)
        .set(providerAuth)
        .send({ radiusKm: 4 });
      expect(shrinkArea.status).toBe(200);
      expect(shrinkArea.body.serviceArea.radiusKm).toBe(4);

      const newAvailableWindow = await request(app)
        .post(`/api/v1/providers/${providerId}/availability`)
        .set(providerAuth)
        .send({
          dayOfWeek: 4,
          startTime: '10:00',
          endTime: '11:00',
          timezone: 'Australia/Sydney',
          isAvailable: true,
        });
      expect(newAvailableWindow.status).toBe(409);
      expect(newAvailableWindow.body.error.code).toBe('PROVIDER_SUSPENDED');

      const editAvailableWindow = await request(app)
        .patch(`/api/v1/availability/${existingAvailability.body.availability.id}`)
        .set(providerAuth)
        .send({ endTime: '12:00' });
      expect(editAvailableWindow.status).toBe(409);
      expect(editAvailableWindow.body.error.code).toBe('PROVIDER_SUSPENDED');

      const createdDisabled = await request(app)
        .post(`/api/v1/providers/${providerId}/availability`)
        .set(providerAuth)
        .send({
          dayOfWeek: 4,
          startTime: '10:00',
          endTime: '11:00',
          timezone: 'Australia/Sydney',
          isAvailable: false,
        });
      expect(createdDisabled.status).toBe(201);
      disabledAvailability = createdDisabled.body.availability;

      const enableWindow = await request(app)
        .patch(`/api/v1/availability/${disabledAvailability.id}`)
        .set(providerAuth)
        .send({ isAvailable: true });
      expect(enableWindow.status).toBe(409);
      expect(enableWindow.body.error.code).toBe('PROVIDER_SUSPENDED');

      const disableExisting = await request(app)
        .patch(`/api/v1/availability/${existingAvailability.body.availability.id}`)
        .set(providerAuth)
        .send({ isAvailable: false });
      expect(disableExisting.status).toBe(200);
      expect(disableExisting.body.availability.isAvailable).toBe(false);

      const removeArea = await request(app)
        .delete(`/api/v1/provider-service-areas/${existingArea.body.serviceArea.id}`)
        .set(providerAuth);
      expect(removeArea.status).toBe(200);

      const removeAvailability = await request(app)
        .delete(`/api/v1/availability/${existingAvailability.body.availability.id}`)
        .set(providerAuth);
      expect(removeAvailability.status).toBe(200);

      const deactivate = await request(app)
        .delete(`/api/v1/services/${activeService.body.service.id}`)
        .set(providerAuth);
      expect(deactivate.status).toBe(200);
      expect(deactivate.body.service.status).toBe('inactive');

      const forbiddenInsert = await databaseClient.query(
        'SELECT COUNT(*)::int AS count FROM services WHERE provider_id = $1 AND title = $2',
        [providerId, 'Blocked While Suspended'],
      );
      expect(forbiddenInsert.rows[0].count).toBe(0);
    } finally {
      const restored = await request(app)
        .patch(`/api/v1/admin/providers/${providerId}/status`)
        .set(adminAuth)
        .send({ operationalStatus: 'active' });
      expect(restored.status).toBe(200);
    }

    const restoredListing = await request(app)
      .patch(`/api/v1/services/${draftService.id}`)
      .set(providerAuth)
      .send({ status: 'active' });
    expect(restoredListing.status).toBe(200);

    const restoredArea = await request(app)
      .post(`/api/v1/providers/${providerId}/service-areas`)
      .set(providerAuth)
      .send({ locationId: spareLocation.body.location.id, radiusKm: 5 });
    expect(restoredArea.status).toBe(201);

    const restoredAvailability = await request(app)
      .patch(`/api/v1/availability/${disabledAvailability.id}`)
      .set(providerAuth)
      .send({ isAvailable: true });
    expect(restoredAvailability.status).toBe(200);
    expect(restoredAvailability.body.availability.isAvailable).toBe(true);
  });
});
