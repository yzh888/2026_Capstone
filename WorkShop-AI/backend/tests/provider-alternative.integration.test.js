const request = require('supertest');

const { dropTestSchema, installTestSchema, testSchema } = require('./helpers/test-schema');

const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');

jest.setTimeout(60_000);

// 2026-01-05 is a Monday and 2026-01-06 a Tuesday, matching EXTRACT(DOW) 1 and 2.
const MONDAY = '2026-01-05';
const TUESDAY = '2026-01-06';

const SYDNEY = { lat: -33.8688, lng: 151.2093 };
// One shared point for the tie-break fixtures: several providers sit here, so
// their distances from SYDNEY are identical and only the later rules can
// separate them.
const TIE_POINT = { lat: -33.869, lng: 151.2095 };

// Fixed service ids for the tie-break fixtures. The query uses the service id
// as its last resort, so these are chosen to run AGAINST the order the earlier
// rules should produce: if a rule were dropped, the id fallback would sort the
// group backwards and the test would fail every time, not just sometimes.
const TIE_SERVICE_IDS = {
  low: 'aaaaaaaa-0000-4000-8000-000000000001',
  mid: 'aaaaaaaa-0000-4000-8000-000000000002',
  high: 'aaaaaaaa-0000-4000-8000-000000000003',
};

const COUNT_SERVICE_IDS = {
  one: 'cccccccc-0000-4000-8000-000000000001',
  few: 'cccccccc-0000-4000-8000-000000000002',
  many: 'cccccccc-0000-4000-8000-000000000003',
};

// These three are equal on every rule, so the id order below is the expected
// result rather than a decoy.
const EQUAL_PROVIDERS = [
  ['equalOne', 'Equal One', 'bbbbbbbb-0000-4000-8000-000000000001'],
  ['equalTwo', 'Equal Two', 'bbbbbbbb-0000-4000-8000-000000000002'],
  ['equalThree', 'Equal Three', 'bbbbbbbb-0000-4000-8000-000000000003'],
];

// Every field a card may show. Nothing else must ever appear in the response.
const PUBLIC_FIELDS = [
  'serviceId',
  'title',
  'description',
  'priceMinor',
  'currency',
  'categoryId',
  'categoryName',
  'providerId',
  'businessName',
  'ratingAverage',
  'ratingCount',
  'verificationStatus',
  'distanceKm',
  'matchedLocation',
  'createdAt',
];

let db;
let electricianCategoryId;
let cleaningCategoryId;
// Ordering is tested in its own categories, so those fixtures cannot disturb
// the electrician tests and vice versa.
let tieCategoryId;
let countCategoryId;
let equalCategoryId;
let oppositeCategoryId;
const provider = {};
const service = {};

function adminDatabaseConfig() {
  const config = { ...getDatabaseConfig() };
  delete config.options;
  return config;
}

async function insertUser(email) {
  const result = await db.query(
    `INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id`,
    [email, email],
  );
  return result.rows[0].id;
}

async function insertProvider(key, businessName, verificationStatus, ratingAverage, ratingCount) {
  const userId = await insertUser(`${key.toLowerCase()}@alternatives.test`);
  const result = await db.query(
    `INSERT INTO providers (user_id, business_name, verification_status, rating_average, rating_count)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [userId, businessName, verificationStatus, ratingAverage, ratingCount],
  );

  await db.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = 'provider'`,
    [userId],
  );

  provider[key] = result.rows[0].id;
  return provider[key];
}

// Most fixtures do not care about the service id, so it is generated. The
// tie-break fixtures pass a fixed id on purpose: the production query falls
// back to the service id only after every other rule has tied, so fixed ids
// let a test prove which rule actually decided the order.
async function insertService(providerId, categoryId, title, priceMinor, status = 'active', id = null) {
  const result = await db.query(
    `INSERT INTO services (id, provider_id, category_id, title, description, price_minor, currency, status)
     VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6, 'AUD', $7) RETURNING id`,
    [id, providerId, categoryId, title, `${title} description`, priceMinor, status],
  );
  return result.rows[0].id;
}

async function insertServiceArea(providerId, latitude, longitude, city, radiusKm) {
  const location = await db.query(
    `INSERT INTO locations (country_code, city, district, latitude, longitude)
     VALUES ('AU', $1, NULL, $2, $3) RETURNING id`,
    [city, latitude, longitude],
  );
  await db.query(
    `INSERT INTO provider_service_areas (provider_id, location_id, radius_km) VALUES ($1, $2, $3)`,
    [providerId, location.rows[0].id, radiusKm],
  );
  return location.rows[0].id;
}

async function insertAvailability(providerId, dayOfWeek) {
  await db.query(
    `INSERT INTO availability (provider_id, day_of_week, start_time, end_time)
     VALUES ($1, $2, '09:00', '17:00')`,
    [providerId, dayOfWeek],
  );
}

async function countRows(table) {
  const result = await db.query(`SELECT COUNT(*)::int AS total FROM ${table}`);
  return result.rows[0].total;
}

function alternatives(response) {
  return response.body.alternatives.map((item) => item.businessName);
}

async function categoryIdFor(slug) {
  const result = await db.query('SELECT id FROM categories WHERE slug = $1', [slug]);
  return result.rows[0].id;
}

async function installFixtures() {
  electricianCategoryId = await categoryIdFor('electrician');
  cleaningCategoryId = await categoryIdFor('cleaning');
  tieCategoryId = await categoryIdFor('locksmith');
  countCategoryId = await categoryIdFor('plumbing');
  equalCategoryId = await categoryIdFor('air-conditioner-maintenance');
  oppositeCategoryId = await categoryIdFor('home-appliance-repair');

  // The provider whose page the customer is on. Highest rating of the Sydney
  // group on purpose, so a test that still returns it would be obvious.
  await insertProvider('current', 'Current Co', 'verified', 4.99, 100);
  service.current = await insertService(provider.current, electricianCategoryId, 'Current Rewire', 9000);
  await insertServiceArea(provider.current, SYDNEY.lat, SYDNEY.lng, 'Sydney CBD', 20);

  // Three Sydney alternatives, deliberately ordered differently by rating and
  // by distance so the two sorts cannot pass by accident.
  await insertProvider('alpha', 'Alpha Electrical', 'verified', 4.9, 50);
  service.alphaOne = await insertService(provider.alpha, electricianCategoryId, 'Alpha Rewire', 5000);
  // A second active service for the same provider: the card list must still
  // show Alpha only once.
  service.alphaTwo = await insertService(provider.alpha, electricianCategoryId, 'Alpha Inspection', 5100);
  await insertServiceArea(provider.alpha, -33.8700, 151.2100, 'Alpha Suburb', 20);

  await insertProvider('bravo', 'Bravo Electrical', 'verified', 4.7, 30);
  service.bravo = await insertService(provider.bravo, electricianCategoryId, 'Bravo Rewire', 5200);
  await insertServiceArea(provider.bravo, -33.8800, 151.2200, 'Bravo Suburb', 20);

  await insertProvider('charlie', 'Charlie Electrical', 'verified', 4.5, 20);
  service.charlie = await insertService(provider.charlie, electricianCategoryId, 'Charlie Rewire', 5300);
  await insertServiceArea(provider.charlie, -33.9000, 151.2400, 'Charlie Suburb', 20);

  // A fourth Sydney provider, so "at most three" is actually exercised.
  await insertProvider('delta', 'Delta Electrical', 'verified', 4.3, 10);
  service.delta = await insertService(provider.delta, electricianCategoryId, 'Delta Rewire', 5400);
  await insertServiceArea(provider.delta, -33.9200, 151.2600, 'Delta Suburb', 20);

  // Best rating of all, but its service area does not reach Sydney.
  await insertProvider('melbourne', 'Melbourne Electrical', 'verified', 5, 3);
  service.melbourne = await insertService(provider.melbourne, electricianCategoryId, 'Melbourne Rewire', 5500);
  await insertServiceArea(provider.melbourne, -37.8136, 144.9631, 'Melbourne', 20);

  // No service area at all: nothing is known about where it works.
  await insertProvider('noArea', 'No Area Electrical', 'verified', 4.95, 2);
  service.noArea = await insertService(provider.noArea, electricianCategoryId, 'No Area Rewire', 5600);

  // Must never be offered.
  await insertProvider('rejected', 'Rejected Electrical', 'rejected', 5, 99);
  await insertService(provider.rejected, electricianCategoryId, 'Rejected Rewire', 5700);
  await insertServiceArea(provider.rejected, SYDNEY.lat, SYDNEY.lng, 'Rejected Suburb', 20);

  await insertProvider('suspended', 'Suspended Electrical', 'suspended', 5, 99);
  await insertService(provider.suspended, electricianCategoryId, 'Suspended Rewire', 5800);
  await insertServiceArea(provider.suspended, SYDNEY.lat, SYDNEY.lng, 'Suspended Suburb', 20);

  await insertProvider('draftOnly', 'Draft Only Electrical', 'verified', 4.98, 5);
  await insertService(provider.draftOnly, electricianCategoryId, 'Draft Rewire', 5900, 'draft');
  await insertServiceArea(provider.draftOnly, SYDNEY.lat, SYDNEY.lng, 'Draft Suburb', 20);

  // A different category, so category filtering is visible.
  await insertProvider('cleaner', 'Sparkle Cleaning', 'verified', 4.97, 40);
  service.cleaner = await insertService(provider.cleaner, cleaningCategoryId, 'Deep Clean', 2000);

  await insertAvailability(provider.alpha, 1);
  await insertAvailability(provider.bravo, 2);

  // Services of the viewed provider that must not be accepted as serviceId.
  service.currentDraft = await insertService(
    provider.current, electricianCategoryId, 'Current Draft', 9100, 'draft',
  );
  service.currentInactive = await insertService(
    provider.current, electricianCategoryId, 'Current Inactive', 9200, 'inactive',
  );

  // Same spot, different ratings: the rating breaks the distance tie.
  // The service ids run the OTHER way (Low < Mid < High), so if the rating
  // rule were missing the id fallback would put them in the wrong order.
  await insertProvider('tieHigh', 'Tie High', 'verified', 4.8, 10);
  await insertService(provider.tieHigh, tieCategoryId, 'Tie High Lock', 1000, 'active', TIE_SERVICE_IDS.high);
  await insertServiceArea(provider.tieHigh, TIE_POINT.lat, TIE_POINT.lng, 'Tie A', 20);

  await insertProvider('tieMid', 'Tie Mid', 'verified', 4.6, 10);
  await insertService(provider.tieMid, tieCategoryId, 'Tie Mid Lock', 1100, 'active', TIE_SERVICE_IDS.mid);
  await insertServiceArea(provider.tieMid, TIE_POINT.lat, TIE_POINT.lng, 'Tie B', 20);

  await insertProvider('tieLow', 'Tie Low', 'verified', 4.4, 10);
  await insertService(provider.tieLow, tieCategoryId, 'Tie Low Lock', 1200, 'active', TIE_SERVICE_IDS.low);
  await insertServiceArea(provider.tieLow, TIE_POINT.lat, TIE_POINT.lng, 'Tie C', 20);

  // Same spot and the same rating: the number of reviews breaks the tie. Here
  // too the service ids run the other way (One < Few < Many).
  await insertProvider('countMany', 'Count Many', 'verified', 4.5, 200);
  await insertService(provider.countMany, countCategoryId, 'Count Many Pipes', 1300, 'active', COUNT_SERVICE_IDS.many);
  await insertServiceArea(provider.countMany, TIE_POINT.lat, TIE_POINT.lng, 'Count A', 20);

  await insertProvider('countFew', 'Count Few', 'verified', 4.5, 3);
  await insertService(provider.countFew, countCategoryId, 'Count Few Pipes', 1400, 'active', COUNT_SERVICE_IDS.few);
  await insertServiceArea(provider.countFew, TIE_POINT.lat, TIE_POINT.lng, 'Count B', 20);

  // rating_count 1 rather than 0: the schema only allows a 0 count with a 0
  // average, and a 0 average would be a rating difference, not a count one.
  await insertProvider('countNone', 'Count One', 'verified', 4.5, 1);
  await insertService(provider.countNone, countCategoryId, 'Count One Pipes', 1500, 'active', COUNT_SERVICE_IDS.one);
  await insertServiceArea(provider.countNone, TIE_POINT.lat, TIE_POINT.lng, 'Count C', 20);

  // Distance, rating and review count all equal: only the id can separate
  // them, so here the fixed ids ARE the expected order.
  for (const [key, name, serviceId] of EQUAL_PROVIDERS) {
    await insertProvider(key, name, 'verified', 4.2, 7);
    await insertService(provider[key], equalCategoryId, `${name} Aircon`, 1600, 'active', serviceId);
    await insertServiceArea(provider[key], TIE_POINT.lat, TIE_POINT.lng, `Equal ${name}`, 20);
  }

  // Nearest has the worst rating and furthest the best, so distance order and
  // rating order are exactly opposite.
  await insertProvider('nearLow', 'Near Low', 'verified', 4, 5);
  await insertService(provider.nearLow, oppositeCategoryId, 'Near Low Repair', 1700);
  await insertServiceArea(provider.nearLow, -33.8690, 151.2095, 'Near', 20);

  await insertProvider('midMid', 'Mid Mid', 'verified', 4.5, 5);
  await insertService(provider.midMid, oppositeCategoryId, 'Mid Mid Repair', 1800);
  await insertServiceArea(provider.midMid, -33.9138, 151.2093, 'Mid', 20);

  await insertProvider('farHigh', 'Far High', 'verified', 5, 5);
  await insertService(provider.farHigh, oppositeCategoryId, 'Far High Repair', 1900);
  await insertServiceArea(provider.farHigh, -33.9588, 151.2093, 'Far', 20);
}

beforeAll(async () => {
  await installTestSchema();
  db = new Client(adminDatabaseConfig());
  await db.connect();
  await db.query(`SET search_path TO "${testSchema}", public`);
  await installFixtures();
});

afterAll(async () => {
  if (db) await db.end();
  await closePool();
  await dropTestSchema();
});

function alternativesUrl(providerId) {
  return `/api/v1/providers/${providerId}/alternatives`;
}

describe('GET /api/v1/providers/:providerId/alternatives - choosing the providers', () => {
  test('excludes the provider the customer is currently looking at', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId });

    expect(response.status).toBe(200);
    expect(alternatives(response)).not.toContain('Current Co');
    expect(response.body.alternatives.every((item) => item.providerId !== provider.current)).toBe(true);
  });

  test('returns at most three providers even when more match', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY });

    expect(response.status).toBe(200);
    expect(response.body.alternatives).toHaveLength(3);
  });

  test('never returns the same provider twice, even with several matching services', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY });

    const providerIds = response.body.alternatives.map((item) => item.providerId);
    expect(new Set(providerIds).size).toBe(providerIds.length);
    expect(providerIds).toContain(provider.alpha);
  });

  test('de-duplication happens before the top three are picked', async () => {
    // Alpha has two matching services. If they were cut to three rows first and
    // de-duplicated afterwards, Delta would be pushed out and only two distinct
    // providers would come back.
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY });

    expect(alternatives(response)).toEqual([
      'Alpha Electrical',
      'Bravo Electrical',
      'Charlie Electrical',
    ]);
  });

  test('leaves out services that are not active and providers that are rejected or suspended', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId });

    const names = alternatives(response);
    expect(names).not.toContain('Draft Only Electrical');
    expect(names).not.toContain('Rejected Electrical');
    expect(names).not.toContain('Suspended Electrical');
  });

  test('operational suspension removes an alternative and restoration returns it', async () => {
    const alternativeIds = async () => {
      const response = await request(app)
        .get(alternativesUrl(provider.current))
        .query({ categoryId: electricianCategoryId, ...SYDNEY });

      expect(response.status).toBe(200);
      return response.body.alternatives.map((item) => item.providerId);
    };

    expect(await alternativeIds()).toContain(provider.alpha);

    try {
      await db.query(
        `UPDATE providers SET operational_status = 'suspended' WHERE id = $1`,
        [provider.alpha],
      );

      expect(await alternativeIds()).not.toContain(provider.alpha);
    } finally {
      await db.query(
        `UPDATE providers SET operational_status = 'active' WHERE id = $1`,
        [provider.alpha],
      );
    }

    expect(await alternativeIds()).toContain(provider.alpha);
  });

  test('only offers providers from the requested category', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: cleaningCategoryId });

    expect(response.status).toBe(200);
    expect(alternatives(response)).toEqual(['Sparkle Cleaning']);
  });

  test('an inactive ancestor hides alternative cards and the source Service', async () => {
    const insertCategory = async (name, slug, parentId = null) => {
      const result = await db.query(
        'INSERT INTO categories (name, slug, parent_id) VALUES ($1, $2, $3) RETURNING id',
        [name, slug, parentId],
      );
      return result.rows[0].id;
    };
    const parentId = await insertCategory('Alternative Ancestor Parent', 'alternative-ancestor-parent');
    const childId = await insertCategory('Alternative Ancestor Child', 'alternative-ancestor-child', parentId);
    const leafId = await insertCategory('Alternative Ancestor Leaf', 'alternative-ancestor-leaf', childId);
    const sourceServiceId = await insertService(provider.current, leafId, 'Current Ancestor Work', 9300);
    const alternativeServiceId = await insertService(provider.alpha, leafId, 'Alpha Ancestor Work', 5300);

    const byCategory = () => request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: leafId, ...SYDNEY });
    const byService = () => request(app)
      .get(alternativesUrl(provider.current))
      .query({ serviceId: sourceServiceId });

    const beforeByCategory = await byCategory();
    const beforeByService = await byService();
    expect(beforeByCategory.status).toBe(200);
    expect(beforeByCategory.body.alternatives.map((item) => item.serviceId))
      .toEqual([alternativeServiceId]);
    expect(beforeByService.status).toBe(200);
    expect(beforeByService.body.alternatives.map((item) => item.serviceId))
      .toEqual([alternativeServiceId]);

    await db.query('UPDATE categories SET is_active = FALSE WHERE id = $1', [parentId]);
    try {
      const storedServices = await db.query(
        'SELECT id, category_id, status FROM services WHERE id = ANY($1::uuid[])',
        [[sourceServiceId, alternativeServiceId]],
      );
      expect(storedServices.rowCount).toBe(2);
      expect(storedServices.rows.every((row) => row.category_id === leafId && row.status === 'active'))
        .toBe(true);
      const descendants = await db.query(
        'SELECT is_active FROM categories WHERE id = ANY($1::uuid[])',
        [[childId, leafId]],
      );
      expect(descendants.rowCount).toBe(2);
      expect(descendants.rows.every((row) => row.is_active)).toBe(true);

      const hiddenByCategory = await byCategory();
      expect(hiddenByCategory.status).toBe(200);
      expect(hiddenByCategory.body.alternatives).toEqual([]);
      const hiddenByService = await byService();
      expect(hiddenByService.status).toBe(404);
      expect(hiddenByService.body.error.code).toBe('SERVICE_NOT_FOUND');
    } finally {
      await db.query('UPDATE categories SET is_active = TRUE WHERE id = $1', [parentId]);
    }

    const restored = await byCategory();
    expect(restored.status).toBe(200);
    expect(restored.body.alternatives.map((item) => item.serviceId))
      .toEqual([alternativeServiceId]);
    const restoredByService = await byService();
    expect(restoredByService.status).toBe(200);
    expect(restoredByService.body.alternatives.map((item) => item.serviceId))
      .toEqual([alternativeServiceId]);
  });

  test('returns fewer than three when only one other provider matches', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: cleaningCategoryId });

    expect(response.body.alternatives).toHaveLength(1);
  });

  test('returns an empty list rather than padding it with unrelated providers', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.cleaner))
      .query({ categoryId: cleaningCategoryId });

    expect(response.status).toBe(200);
    expect(response.body.alternatives).toEqual([]);
  });
});

describe('GET /api/v1/providers/:providerId/alternatives - service area and ordering', () => {
  test('with coordinates, only providers whose service area covers the customer are offered', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY });

    const names = alternatives(response);
    // Melbourne has the best rating of all but does not cover Sydney, and
    // No Area Electrical has no service area at all.
    expect(names).not.toContain('Melbourne Electrical');
    expect(names).not.toContain('No Area Electrical');
  });

  test('with coordinates, the nearest provider comes first and distance is reported', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY });

    expect(alternatives(response)).toEqual([
      'Alpha Electrical',
      'Bravo Electrical',
      'Charlie Electrical',
    ]);
    expect(response.body.criteria.sort).toBe('distance_asc');
    expect(response.body.criteria.hasLocation).toBe(true);

    const distances = response.body.alternatives.map((item) => item.distanceKm);
    expect(distances.every((value) => typeof value === 'number')).toBe(true);
    expect(distances[0]).toBeLessThan(distances[1]);
    expect(distances[1]).toBeLessThan(distances[2]);
  });

  test('radiusKm narrows the list further', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY, radiusKm: 1 });

    expect(response.status).toBe(200);
    expect(alternatives(response)).toEqual(['Alpha Electrical']);
  });

  test('without coordinates, providers are ordered by rating and no distance is claimed', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId });

    // Melbourne and No Area are included here: with no customer location there
    // is nothing to check a service area against, and nothing is claimed about
    // one either.
    expect(alternatives(response)).toEqual([
      'Melbourne Electrical',
      'No Area Electrical',
      'Alpha Electrical',
    ]);
    expect(response.body.criteria.sort).toBe('rating_desc');
    expect(response.body.criteria.hasLocation).toBe(false);

    for (const item of response.body.alternatives) {
      expect(item.distanceKm).toBeNull();
      expect(item.matchedLocation).toBeNull();
      // ratingCount travels with the average so a card can show what it is based on.
      expect(typeof item.ratingCount).toBe('number');
    }
  });

  test('the same query twice returns the same order', async () => {
    const first = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId });
    const second = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId });

    expect(alternatives(first)).toEqual(alternatives(second));
  });

  test('a preferred date keeps only providers available that weekday', async () => {
    const monday = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY, availableOn: MONDAY });
    expect(alternatives(monday)).toEqual(['Alpha Electrical']);

    const tuesday = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY, availableOn: TUESDAY });
    expect(alternatives(tuesday)).toEqual(['Bravo Electrical']);
  });

  test('equal distances are separated by the rating, not by the service id', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: tieCategoryId, ...SYDNEY });

    expect(alternatives(response)).toEqual(['Tie High', 'Tie Mid', 'Tie Low']);

    // All three really are the same distance away, so the rating is doing the
    // work, and their service ids run the opposite way: sorting by id alone
    // would have produced Tie Low, Tie Mid, Tie High.
    const distances = response.body.alternatives.map((item) => item.distanceKm);
    expect(distances[0]).toBeCloseTo(distances[1], 6);
    expect(distances[1]).toBeCloseTo(distances[2], 6);
    expect(response.body.alternatives.map((item) => item.serviceId)).toEqual([
      TIE_SERVICE_IDS.high,
      TIE_SERVICE_IDS.mid,
      TIE_SERVICE_IDS.low,
    ]);
  });

  test('equal ratings are separated by the number of reviews, not by the service id', async () => {
    const expectedNames = ['Count Many', 'Count Few', 'Count One'];
    // Their service ids run the opposite way, so sorting by id alone would
    // have produced Count One, Count Few, Count Many.
    const expectedIds = [
      COUNT_SERVICE_IDS.many,
      COUNT_SERVICE_IDS.few,
      COUNT_SERVICE_IDS.one,
    ];

    const withLocation = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: countCategoryId, ...SYDNEY });
    expect(alternatives(withLocation)).toEqual(expectedNames);
    expect(withLocation.body.alternatives.map((item) => item.serviceId)).toEqual(expectedIds);
    expect(withLocation.body.alternatives.map((item) => item.ratingCount)).toEqual([200, 3, 1]);

    const withoutLocation = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: countCategoryId });
    expect(alternatives(withoutLocation)).toEqual(expectedNames);
    expect(withoutLocation.body.alternatives.map((item) => item.serviceId)).toEqual(expectedIds);
  });

  test('providers that are equal on every rule fall back to the service id', async () => {
    const first = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: equalCategoryId, ...SYDNEY });
    const second = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: equalCategoryId, ...SYDNEY });
    const third = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: equalCategoryId });

    // Same distance, same rating, same review count: the service id is the only
    // thing left, and it gives one fixed order rather than an arbitrary one.
    const expectedNames = EQUAL_PROVIDERS.map(([, name]) => name);
    const expectedIds = EQUAL_PROVIDERS.map(([, , serviceId]) => serviceId);

    expect(alternatives(first)).toEqual(expectedNames);
    expect(first.body.alternatives.map((item) => item.serviceId)).toEqual(expectedIds);
    expect(alternatives(second)).toEqual(expectedNames);
    expect(alternatives(third)).toEqual(expectedNames);
  });

  test('distance order and rating order can disagree, and each sort follows its own rule', async () => {
    const byDistance = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: oppositeCategoryId, ...SYDNEY });
    expect(alternatives(byDistance)).toEqual(['Near Low', 'Mid Mid', 'Far High']);

    const byRating = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: oppositeCategoryId });
    expect(alternatives(byRating)).toEqual(['Far High', 'Mid Mid', 'Near Low']);
  });

  test('a preferred time outside the working hours removes the provider', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({
        categoryId: electricianCategoryId,
        ...SYDNEY,
        availableOn: MONDAY,
        availableTime: '22:00',
      });

    expect(response.body.alternatives).toEqual([]);
  });
});

describe('GET /api/v1/providers/:providerId/alternatives - reading the service need', () => {
  test('categoryId is used directly', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: cleaningCategoryId });

    expect(response.body.criteria.categoryId).toBe(cleaningCategoryId);
    expect(response.body.criteria.categorySlug).toBeNull();
  });

  test('an active service of the provider in the path gives its category', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ serviceId: service.current });

    expect(response.status).toBe(200);
    expect(response.body.criteria.categoryId).toBe(electricianCategoryId);
    expect(alternatives(response)).toEqual([
      'Melbourne Electrical',
      'No Area Electrical',
      'Alpha Electrical',
    ]);
  });

  test('a serviceId belonging to another provider is refused', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ serviceId: service.alphaOne });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('SERVICE_NOT_FOUND');
  });

  test('a draft service of the same provider is refused', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ serviceId: service.currentDraft });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('SERVICE_NOT_FOUND');
  });

  test('an inactive service of the same provider is refused', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ serviceId: service.currentInactive });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('SERVICE_NOT_FOUND');
  });

  test('free text is read with the same parser the search endpoint uses', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ q: 'I need an electrician' });

    expect(response.status).toBe(200);
    expect(response.body.criteria.categorySlug).toBe('electrician');
    expect(response.body.criteria.categoryId).toBeNull();
    expect(alternatives(response)).toContain('Alpha Electrical');
  });

  test('free text follows a newly added category and its active parent', async () => {
    const parent = await db.query(
      'INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id',
      ['Alternative Pet Care', 'alternative-pet-care'],
    );
    const parentId = parent.rows[0].id;
    const child = await db.query(
      'INSERT INTO categories (name, slug, parent_id) VALUES ($1, $2, $3) RETURNING id',
      ['Alternative Pet Grooming', 'alternative-pet-grooming', parentId],
    );
    const serviceId = await insertService(
      provider.alpha, child.rows[0].id, 'Alpha Pet Grooming', 4500,
    );
    const byText = () => request(app)
      .get(alternativesUrl(provider.current))
      .query({ q: 'Alternative Pet Grooming' });

    const active = await byText();
    expect(active.status).toBe(200);
    expect(active.body.criteria.categorySlug).toBe('alternative-pet-grooming');
    expect(active.body.alternatives.map((item) => item.serviceId)).toEqual([serviceId]);

    await db.query('UPDATE categories SET is_active = FALSE WHERE id = $1', [parentId]);
    try {
      const hidden = await byText();
      expect(hidden.status).toBe(400);
      expect(hidden.body.error.code).toBe('CATEGORY_REQUIRED');
    } finally {
      await db.query('UPDATE categories SET is_active = TRUE WHERE id = $1', [parentId]);
    }

    const restored = await byText();
    expect(restored.status).toBe(200);
    expect(restored.body.alternatives.map((item) => item.serviceId)).toEqual([serviceId]);
  });

  test('a date and time inside the free text are understood', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ q: 'I need an electrician', availableOn: MONDAY });

    expect(response.body.criteria.availableOn).toBe(MONDAY);
    expect(alternatives(response)).toEqual(['Alpha Electrical']);
  });

  test('an explicit categoryId wins over the category in the text', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: cleaningCategoryId, q: 'I need an electrician' });

    expect(response.body.criteria.categoryId).toBe(cleaningCategoryId);
    expect(alternatives(response)).toEqual(['Sparkle Cleaning']);
  });

  test('a request with no usable service need is rejected instead of guessed', async () => {
    const response = await request(app).get(alternativesUrl(provider.current));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('CATEGORY_REQUIRED');
  });

  test('free text with no recognisable category is also rejected', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ q: 'something the parser does not know' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('CATEGORY_REQUIRED');
  });

  test('a serviceId that does not exist is reported instead of being ignored', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ serviceId: '11111111-1111-4111-8111-111111111111' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('SERVICE_NOT_FOUND');
  });

  test('"near me" without coordinates is refused, not quietly answered by rating', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ q: 'I need an electrician near me' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('LOCATION_REQUIRED');
  });

  test('"near me" with coordinates is answered by distance', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ q: 'I need an electrician near me', ...SYDNEY });

    expect(response.status).toBe(200);
    expect(response.body.criteria.sort).toBe('distance_asc');
    expect(alternatives(response)).toEqual([
      'Alpha Electrical',
      'Bravo Electrical',
      'Charlie Electrical',
    ]);
  });

  test('no coordinates and no "near me" still gives the rating-based list', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ q: 'I need an electrician' });

    expect(response.status).toBe(200);
    expect(response.body.criteria.sort).toBe('rating_desc');
    expect(response.body.criteria.hasLocation).toBe(false);
  });

  test('an unknown provider is reported', async () => {
    const response = await request(app)
      .get(alternativesUrl('22222222-2222-4222-8222-222222222222'))
      .query({ categoryId: electricianCategoryId });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('PROVIDER_NOT_FOUND');
  });

  test('a suspended source provider cannot be used through a known provider or service id', async () => {
    const byCategory = () => request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId });

    const byService = () => request(app)
      .get(alternativesUrl(provider.current))
      .query({ serviceId: service.current });

    expect((await byCategory()).status).toBe(200);
    expect((await byService()).status).toBe(200);

    await db.query(
      `UPDATE providers SET operational_status = 'suspended' WHERE id = $1`,
      [provider.current],
    );

    try {
      const categoryResponse = await byCategory();
      const serviceResponse = await byService();

      expect(categoryResponse.status).toBe(404);
      expect(categoryResponse.body.error.code).toBe('PROVIDER_NOT_FOUND');
      expect(serviceResponse.status).toBe(404);
      expect(serviceResponse.body.error.code).toBe('PROVIDER_NOT_FOUND');
    } finally {
      await db.query(
        `UPDATE providers SET operational_status = 'active' WHERE id = $1`,
        [provider.current],
      );
    }

    expect((await byCategory()).status).toBe(200);
    expect((await byService()).status).toBe(200);
  });
});

describe('GET /api/v1/providers/:providerId/alternatives - validation and response shape', () => {
  test('rejects a providerId that is not a uuid', async () => {
    const response = await request(app)
      .get(alternativesUrl('not-a-uuid'))
      .query({ categoryId: electricianCategoryId });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('rejects lat without lng', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, lat: SYDNEY.lat });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('rejects radiusKm without coordinates', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, radiusKm: 5 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('rejects availableTime without availableOn', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, availableTime: '09:00' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('rejects an unknown query parameter instead of ignoring it', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, requestId: service.current });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('returns only the public card fields', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY });

    for (const item of response.body.alternatives) {
      expect(Object.keys(item).sort()).toEqual([...PUBLIC_FIELDS].sort());
    }
  });

  test('reports what the list was actually built from', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY, availableOn: MONDAY });

    expect(response.body.criteria).toEqual({
      categoryId: electricianCategoryId,
      categorySlug: null,
      sort: 'distance_asc',
      hasLocation: true,
      availableOn: MONDAY,
      availableTime: null,
    });
  });

  test('prices are the listed service prices, not a quote', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY });

    const alpha = response.body.alternatives.find((item) => item.providerId === provider.alpha);
    // Alpha has two matching services; whichever one the card shows, the
    // price must be that service's own listed price, unchanged.
    expect([service.alphaOne, service.alphaTwo]).toContain(alpha.serviceId);
    const listed = await db.query('SELECT price_minor, currency FROM services WHERE id = $1', [
      alpha.serviceId,
    ]);
    expect(alpha.priceMinor).toBe(Number(listed.rows[0].price_minor));
    expect(alpha.currency).toBe(listed.rows[0].currency);
  });
});

describe('GET /api/v1/providers/:providerId/alternatives - dates inside the free text', () => {
  beforeAll(() => {
    // Only Date is faked; the timers stay real so supertest and pg keep working.
    jest.useFakeTimers({
      doNotFake: [
        'nextTick',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
        'queueMicrotask',
        'performance',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'hrtime',
      ],
    });
    // Sunday 2026-01-04 in the server's own timezone, so "tomorrow" is the
    // Monday the fixtures use and the test does not depend on the real date.
    jest.setSystemTime(new Date(2026, 0, 4, 10, 0, 0));
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  test('"tomorrow morning" becomes the next calendar day at 09:00', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ q: 'I need an electrician tomorrow morning', ...SYDNEY });

    expect(response.status).toBe(200);
    expect(response.body.criteria.availableOn).toBe(MONDAY);
    expect(response.body.criteria.availableTime).toBe('09:00');
    // Alpha is the only fixture available on a Monday morning.
    expect(alternatives(response)).toEqual(['Alpha Electrical']);
  });

  test('"today" becomes the server\'s own calendar date', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ q: 'I need an electrician today', ...SYDNEY });

    expect(response.status).toBe(200);
    expect(response.body.criteria.availableOn).toBe('2026-01-04');
    // That Sunday nobody in the fixtures works, and the answer is an empty
    // list rather than providers who are not actually available.
    expect(response.body.alternatives).toEqual([]);
  });

  test('an explicit availableOn still wins over the date in the text', async () => {
    const response = await request(app)
      .get(alternativesUrl(provider.current))
      .query({ q: 'I need an electrician today', availableOn: TUESDAY, ...SYDNEY });

    expect(response.body.criteria.availableOn).toBe(TUESDAY);
    expect(alternatives(response)).toEqual(['Bravo Electrical']);
  });
});

describe('GET /api/v1/providers/:providerId/alternatives - stays read-only', () => {
  test('viewing alternatives changes nothing in the database', async () => {
    const tables = [
      'service_requests',
      'service_request_attachments',
      'quotes',
      'bookings',
      'messages',
      'conversations',
      'user_interactions',
      'services',
      'providers',
    ];

    const before = {};
    for (const table of tables) before[table] = await countRows(table);

    await request(app)
      .get(alternativesUrl(provider.current))
      .query({ categoryId: electricianCategoryId, ...SYDNEY });
    await request(app)
      .get(alternativesUrl(provider.current))
      .query({ q: 'I need an electrician tomorrow' });

    for (const table of tables) {
      expect(await countRows(table)).toBe(before[table]);
    }
  });

  test('only GET is offered on this path', async () => {
    const response = await request(app)
      .post(alternativesUrl(provider.current))
      .send({ categoryId: electricianCategoryId });

    expect(response.status).toBe(404);
  });
});
