const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET =
  'service-area-location-access-secret-at-least-32-characters';
process.env.JWT_REFRESH_SECRET =
  'service-area-location-refresh-secret-at-least-32-characters';
// Longer than LOCATION_SELECTION_TOKEN_TTL_SECONDS (900s), so the expired
// selection test can move the clock past the selection lifetime while the
// caller's access token is still valid.
process.env.JWT_ACCESS_EXPIRES_IN = '1h';
process.env.JWT_REFRESH_EXPIRES_IN = '7d';
process.env.GEOAPIFY_API_KEY = 'test-geoapify-api-key';
process.env.GEOAPIFY_TIMEOUT_MS = '5000';
process.env.GEOAPIFY_COUNTRY_CODES = '';
process.env.LOCATION_SELECTION_TOKEN_SECRET =
  'service-area-location-selection-secret-at-least-32-characters';
process.env.LOCATION_SELECTION_TOKEN_TTL_SECONDS = '900';

const testSchema =
  `workshop_ai_service_area_location_test_${process.pid}_${Date.now()}`
    .toLowerCase();

process.env.DB_SCHEMA = testSchema;

const originalFetch = global.fetch;

const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');
const recommendationRepository = require('../src/repositories/recommendation.repository');

jest.setTimeout(60_000);

let databaseClient;
let category;
const actors = {};

const KADIKOY = {
  place_id: 'geoapify-kadikoy',
  formatted: 'Kadikoy, Istanbul, Turkiye',
  address_line1: 'Kadikoy',
  address_line2: 'Istanbul, Turkiye',
  country_code: 'tr',
  country: 'Turkiye',
  state: 'Istanbul',
  city: 'Istanbul',
  district: 'Kadikoy',
  lat: 40.9906,
  lon: 29.0286,
  result_type: 'district',
};

const PRIVATE_HOUSE = {
  place_id: 'geoapify-private-house',
  formatted: '12 Private Street, Moda, Kadikoy, Istanbul, Turkiye',
  address_line1: '12 Private Street',
  address_line2: 'Moda, Kadikoy, Istanbul, Turkiye',
  country_code: 'tr',
  country: 'Turkiye',
  city: 'Istanbul',
  suburb: 'Moda',
  housenumber: '12',
  lat: 40.9801,
  lon: 29.0252,
  result_type: 'building',
};

const MODA = {
  place_id: 'geoapify-moda',
  formatted: 'Moda, Kadikoy, Istanbul, Turkiye',
  address_line1: 'Moda',
  address_line2: 'Kadikoy, Istanbul, Turkiye',
  country_code: 'tr',
  country: 'Turkiye',
  city: 'Istanbul',
  suburb: 'Moda',
  lat: 40.9817,
  lon: 29.0266,
  result_type: 'suburb',
};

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
  const migrations = fs.readdirSync(migrationDirectory)
    .filter((filename) => /^\d{3}_[a-z0-9_]+\.sql$/.test(filename))
    .sort();

  for (const filename of migrations) {
    await databaseClient.query(
      fs.readFileSync(path.join(migrationDirectory, filename), 'utf8'),
    );
  }

  await databaseClient.query(
    fs.readFileSync(
      path.resolve(__dirname, '../database/seeds/001_roles_and_categories.sql'),
      'utf8',
    ),
  );
}

async function registerActor(key, name) {
  const password = `${name.replace(/\s/g, '-')}-Secure-Password-42`;
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({ name, email: `${key}@service-area-location.test`, password });

  expect(response.status).toBe(201);
  actors[key] = {
    accessToken: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
    user: response.body.user,
    password,
  };
}

async function refreshActor(key) {
  const refresh = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ refreshToken: actors[key].refreshToken });
  expect(refresh.status).toBe(200);
  actors[key].accessToken = refresh.body.tokens.accessToken;
  actors[key].refreshToken = refresh.body.tokens.refreshToken;
}

async function makeProvider(key, businessName) {
  const creation = await request(app)
    .post('/api/v1/providers')
    .set(authorization(actors[key]))
    .send({ businessName, experienceYears: 5 });

  expect(creation.status).toBe(201);
  actors[key].provider = creation.body.provider;
  await refreshActor(key);
}

async function makeAdmin(key) {
  await databaseClient.query(
    `
      INSERT INTO user_roles (user_id, role_id)
      SELECT $1, id FROM roles WHERE code = 'admin'
      ON CONFLICT DO NOTHING
    `,
    [actors[key].user.id],
  );
  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: `${key}@service-area-location.test`, password: actors[key].password });
  expect(login.status).toBe(200);
  actors[key].accessToken = login.body.tokens.accessToken;
}

async function selectionTokenFor(result) {
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: async () => ({ results: [result] }),
  });

  const response = await request(app)
    .get(`/api/v1/location-suggestions?q=${encodeURIComponent(result.address_line1)}`);

  expect(response.status).toBe(200);
  expect(response.body.suggestions).toHaveLength(1);
  return response.body.suggestions[0].selectionToken;
}

function createArea(actor, providerId, body) {
  return request(app)
    .post(`/api/v1/providers/${providerId}/service-areas`)
    .set(authorization(actor))
    .send(body);
}

async function locationRowsFor(externalPlaceId) {
  return (await databaseClient.query(
    `
      SELECT *
      FROM locations
      WHERE geocoding_provider = 'geoapify'
        AND external_place_id = $1
      ORDER BY created_at
    `,
    [externalPlaceId],
  )).rows;
}

beforeAll(async () => {
  global.fetch = jest.fn();
  await installTestSchema();

  category = (await databaseClient.query(
    "SELECT id, slug FROM categories WHERE slug = 'electrician'",
  )).rows[0];

  await registerActor('customer', 'Area Customer');
  await registerActor('provider', 'Area Provider');
  await registerActor('otherProvider', 'Other Area Provider');
  await registerActor('admin', 'Area Admin');
  await makeProvider('provider', 'Kadikoy Electrical');
  await makeProvider('otherProvider', 'Moda Electrical');
  await makeAdmin('admin');

  const service = await request(app)
    .post('/api/v1/services')
    .set(authorization(actors.provider))
    .send({
      categoryId: category.id,
      title: 'Electrician in Kadikoy',
      description: 'Wiring and socket repairs.',
      priceMinor: 150000,
      currency: 'TRY',
      status: 'active',
    });
  expect(service.status).toBe(201);
});

afterAll(async () => {
  global.fetch = originalFetch;
  await closePool();
  if (databaseClient) {
    await databaseClient.query(`DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`);
    await databaseClient.end();
  }
});

describe('provider service area from a Geoapify selection', () => {
  test('creates a public location with signed coordinates and no address text', async () => {
    const selectionToken = await selectionTokenFor(KADIKOY);
    const response = await createArea(actors.provider, actors.provider.provider.id, {
      selectionToken,
      radiusKm: 10,
    });

    expect(response.status).toBe(201);
    expect(response.body.serviceArea).toMatchObject({
      providerId: actors.provider.provider.id,
      radiusKm: 10,
      location: { countryCode: 'TR', city: 'Istanbul', district: 'Kadikoy' },
    });
    expect(response.body.serviceArea.location).not.toHaveProperty('address');

    const rows = await locationRowsFor('geoapify-kadikoy');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: response.body.serviceArea.locationId,
      visibility: 'public',
      owner_user_id: null,
      address: null,
      country_code: 'TR',
    });
    expect(Number(rows[0].latitude)).toBeCloseTo(40.9906, 6);
    expect(Number(rows[0].longitude)).toBeCloseTo(29.0286, 6);
  });

  test('reuses the same public location for another provider', async () => {
    const selectionToken = await selectionTokenFor(KADIKOY);
    const response = await createArea(actors.otherProvider, actors.otherProvider.provider.id, {
      selectionToken,
      radiusKm: 5,
    });

    expect(response.status).toBe(201);
    const rows = await locationRowsFor('geoapify-kadikoy');
    expect(rows).toHaveLength(1);
    expect(response.body.serviceArea.locationId).toBe(rows[0].id);
  });

  test('reports a duplicate area for the same provider and place', async () => {
    const selectionToken = await selectionTokenFor(KADIKOY);
    const response = await createArea(actors.provider, actors.provider.provider.id, {
      selectionToken,
      radiusKm: 20,
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('SERVICE_AREA_EXISTS');
  });

  test('rejects a precise address and stores nothing for it', async () => {
    const selectionToken = await selectionTokenFor(PRIVATE_HOUSE);
    const response = await createArea(actors.provider, actors.provider.provider.id, {
      selectionToken,
      radiusKm: 10,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('SERVICE_AREA_LOCATION_NOT_ALLOWED');
    expect(await locationRowsFor('geoapify-private-house')).toHaveLength(0);
  });

  test('rejects a tampered selection token', async () => {
    const selectionToken = await selectionTokenFor(MODA);
    const tampered = selectionToken.slice(0, -1) + (selectionToken.endsWith('a') ? 'b' : 'a');
    const response = await createArea(actors.provider, actors.provider.provider.id, {
      selectionToken: tampered,
      radiusKm: 10,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_LOCATION_SELECTION');
  });

  test('rejects an expired selection token', async () => {
    const start = Math.floor(Date.now() / 1000);
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(start * 1000);
    let selectionToken;
    try {
      selectionToken = await selectionTokenFor(MODA);
    } finally {
      nowSpy.mockRestore();
    }
    const laterSpy = jest.spyOn(Date, 'now').mockReturnValue((start + 901) * 1000);
    let response;
    try {
      response = await createArea(actors.provider, actors.provider.provider.id, {
        selectionToken,
        radiusKm: 10,
      });
    } finally {
      laterSpy.mockRestore();
    }

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('LOCATION_SELECTION_EXPIRED');
  });

  test('requires exactly one location source', async () => {
    const selectionToken = await selectionTokenFor(MODA);
    const kadikoyId = (await locationRowsFor('geoapify-kadikoy'))[0].id;

    const both = await createArea(actors.provider, actors.provider.provider.id, {
      selectionToken,
      locationId: kadikoyId,
      radiusKm: 10,
    });
    const neither = await createArea(actors.provider, actors.provider.provider.id, {
      radiusKm: 10,
    });

    expect(both.status).toBe(400);
    expect(both.body.error.code).toBe('VALIDATION_ERROR');
    expect(neither.status).toBe(400);
    expect(neither.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('a customer cannot create a public service area', async () => {
    const selectionToken = await selectionTokenFor(MODA);
    const response = await createArea(actors.customer, actors.provider.provider.id, {
      selectionToken,
      radiusKm: 10,
    });

    expect(response.status).toBe(403);
    expect(await locationRowsFor('geoapify-moda')).toHaveLength(0);
  });

  test('a provider cannot add an area to another provider', async () => {
    const selectionToken = await selectionTokenFor(MODA);
    const response = await createArea(actors.otherProvider, actors.provider.provider.id, {
      selectionToken,
      radiusKm: 10,
    });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  test('an admin can create an area for a provider from a selection', async () => {
    const selectionToken = await selectionTokenFor(MODA);
    const response = await createArea(actors.admin, actors.provider.provider.id, {
      selectionToken,
      radiusKm: 3,
    });

    expect(response.status).toBe(201);
    expect(response.body.serviceArea.location).toMatchObject({ city: 'Istanbul' });
  });
});

describe('provider service area from an existing location', () => {
  test('rejects a public location without coordinates', async () => {
    const legacy = (await databaseClient.query(
      "INSERT INTO locations (country_code, city, district) VALUES ('TR', 'Istanbul', 'Uskudar') RETURNING id",
    )).rows[0];

    const response = await createArea(actors.provider, actors.provider.provider.id, {
      locationId: legacy.id,
      radiusKm: 10,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('LOCATION_COORDINATES_REQUIRED');
  });

  test('rejects a customer private location without exposing it', async () => {
    const selectionToken = await selectionTokenFor(PRIVATE_HOUSE);
    const resolved = await request(app)
      .post('/api/v1/locations/resolve')
      .set(authorization(actors.customer))
      .send({ selectionToken });

    // The customer private-address flow is unchanged.
    expect(resolved.status).toBe(201);
    expect(resolved.body).toMatchObject({
      created: true,
      location: {
        address: '12 Private Street, Moda, Kadikoy, Istanbul, Turkiye',
        latitude: 40.9801,
        longitude: 29.0252,
      },
    });
    const privateRow = (await databaseClient.query(
      'SELECT visibility, owner_user_id FROM locations WHERE id = $1',
      [resolved.body.location.id],
    )).rows[0];
    expect(privateRow).toEqual({ visibility: 'private', owner_user_id: actors.customer.user.id });

    const response = await createArea(actors.provider, actors.provider.provider.id, {
      locationId: resolved.body.location.id,
      radiusKm: 10,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_LOCATION');
    expect(JSON.stringify(response.body)).not.toContain('Private Street');
  });

  test('accepts a public location that has coordinates', async () => {
    const seeded = (await databaseClient.query(
      `
        INSERT INTO locations (country_code, city, district, latitude, longitude)
        VALUES ('TR', 'Istanbul', 'Besiktas', 41.0422, 29.0083)
        RETURNING id
      `,
    )).rows[0];

    const response = await createArea(actors.otherProvider, actors.otherProvider.provider.id, {
      locationId: seeded.id,
      radiusKm: 4,
    });

    expect(response.status).toBe(201);
    expect(response.body.serviceArea.location).toEqual({
      countryCode: 'TR',
      city: 'Istanbul',
      district: 'Besiktas',
    });
  });
});

describe('location search with a resolved service area', () => {
  test('distance search includes the provider inside the radius only', async () => {
    const near = await request(app)
      .get('/api/v1/search?lat=40.9900&lng=29.0300&radiusKm=10');
    const far = await request(app)
      .get('/api/v1/search?lat=39.9334&lng=32.8597&radiusKm=10');

    expect(near.status).toBe(200);
    expect(near.body.results.map((item) => item.providerId))
      .toContain(actors.provider.provider.id);
    expect(far.status).toBe(200);
    expect(far.body.results.map((item) => item.providerId))
      .not.toContain(actors.provider.provider.id);
  });

  test('recommendation candidates include the provider', async () => {
    const candidates = await recommendationRepository.findRecommendationCandidates({
      categorySlug: 'electrician',
      latitude: 40.99,
      longitude: 29.03,
      radiusKm: 10,
      limit: 50,
    });

    expect(candidates.map((item) => item.providerId))
      .toContain(actors.provider.provider.id);
  });
});

describe('historical and shared location safeguards', () => {
  test('a legacy area without coordinates can be updated and removed but is never geocoded', async () => {
    const legacyLocation = (await databaseClient.query(
      "INSERT INTO locations (country_code, city, district) VALUES ('TR', 'Istanbul', 'Sisli') RETURNING id",
    )).rows[0];
    const legacyArea = (await databaseClient.query(
      `
        INSERT INTO provider_service_areas (provider_id, location_id, radius_km)
        VALUES ($1, $2, 5)
        RETURNING id
      `,
      [actors.otherProvider.provider.id, legacyLocation.id],
    )).rows[0];

    const updated = await request(app)
      .patch(`/api/v1/provider-service-areas/${legacyArea.id}`)
      .set(authorization(actors.otherProvider))
      .send({ radiusKm: 3 });
    expect(updated.status).toBe(200);

    const removed = await request(app)
      .delete(`/api/v1/provider-service-areas/${legacyArea.id}`)
      .set(authorization(actors.otherProvider));
    expect(removed.status).toBe(200);

    const row = (await databaseClient.query(
      'SELECT latitude, longitude FROM locations WHERE id = $1',
      [legacyLocation.id],
    )).rows[0];
    expect(row).toEqual({ latitude: null, longitude: null });
  });

  test('an admin cannot clear coordinates of a location used by a service area', async () => {
    const kadikoyId = (await locationRowsFor('geoapify-kadikoy'))[0].id;
    const response = await request(app)
      .patch(`/api/v1/locations/${kadikoyId}`)
      .set(authorization(actors.admin))
      .send({ latitude: null, longitude: null });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('LOCATION_IN_USE');

    const unused = (await databaseClient.query(
      `
        INSERT INTO locations (country_code, city, latitude, longitude)
        VALUES ('TR', 'Izmir', 38.4237, 27.1428)
        RETURNING id
      `,
    )).rows[0];
    const cleared = await request(app)
      .patch(`/api/v1/locations/${unused.id}`)
      .set(authorization(actors.admin))
      .send({ latitude: null, longitude: null });
    expect(cleared.status).toBe(200);
  });

  test('only an admin may publish an address through POST /locations', async () => {
    const providerWithAddress = await request(app)
      .post('/api/v1/locations')
      .set(authorization(actors.provider))
      .send({ countryCode: 'TR', city: 'Istanbul', address: '5 Home Street' });
    expect(providerWithAddress.status).toBe(400);
    expect(providerWithAddress.body.error.code).toBe('LOCATION_ADDRESS_NOT_ALLOWED');

    const providerWithoutAddress = await request(app)
      .post('/api/v1/locations')
      .set(authorization(actors.provider))
      .send({ countryCode: 'TR', city: 'Istanbul', district: 'Fatih', address: null });
    expect(providerWithoutAddress.status).toBe(201);

    const adminWithAddress = await request(app)
      .post('/api/v1/locations')
      .set(authorization(actors.admin))
      .send({ countryCode: 'TR', city: 'Istanbul', address: 'Office block' });
    expect(adminWithAddress.status).toBe(201);
  });

  test('a suspended provider cannot create an area and leaves no new location', async () => {
    const VEFA = {
      ...MODA,
      place_id: 'geoapify-vefa',
      formatted: 'Vefa, Fatih, Istanbul, Turkiye',
      address_line1: 'Vefa',
      suburb: 'Vefa',
      lat: 41.0142,
      lon: 28.9603,
    };
    const providerId = actors.otherProvider.provider.id;
    const suspended = await request(app)
      .patch(`/api/v1/admin/providers/${providerId}/status`)
      .set(authorization(actors.admin))
      .send({ operationalStatus: 'suspended' });
    expect(suspended.status).toBe(200);

    try {
      const selectionToken = await selectionTokenFor(VEFA);
      const response = await createArea(actors.otherProvider, providerId, {
        selectionToken,
        radiusKm: 5,
      });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('PROVIDER_SUSPENDED');
      expect(await locationRowsFor('geoapify-vefa')).toHaveLength(0);
    } finally {
      const restored = await request(app)
        .patch(`/api/v1/admin/providers/${providerId}/status`)
        .set(authorization(actors.admin))
        .send({ operationalStatus: 'active' });
      expect(restored.status).toBe(200);
    }
  });
});
