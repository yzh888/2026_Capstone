const fs = require('node:fs');
const path = require('node:path');

process.env.NODE_ENV = 'test';

const testSchema = `workshop_ai_search_test_${process.pid}_${Date.now()}`.toLowerCase();
process.env.DB_SCHEMA = testSchema;

const { Client } = require('pg');
const { search } = require('../src/repositories/search.repository');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');

jest.setTimeout(60_000);

let databaseClient;
let categoryElectrician;
let categoryCleaning;
const fixtures = {};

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

  const seedSql = fs.readFileSync(
    path.resolve(__dirname, '../database/seeds/001_roles_and_categories.sql'),
    'utf8',
  );
  await databaseClient.query(seedSql);

  categoryElectrician = (
    await databaseClient.query(`SELECT id FROM categories WHERE slug = 'electrician'`)
  ).rows[0];
  categoryCleaning = (
    await databaseClient.query(`SELECT id FROM categories WHERE slug = 'cleaning'`)
  ).rows[0];
}

async function insertUser(email, displayName) {
  const result = await databaseClient.query(
    `INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id`,
    [email, displayName],
  );
  return result.rows[0].id;
}

async function insertProvider(businessName, verificationStatus, ratingAverage, ratingCount) {
  const userId = await insertUser(
    `${businessName.toLowerCase().replace(/\s+/g, '-')}@example.test`,
    businessName,
  );
  const result = await databaseClient.query(
    `INSERT INTO providers (user_id, business_name, verification_status, rating_average, rating_count)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [userId, businessName, verificationStatus, ratingAverage, ratingCount],
  );

  await databaseClient.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = 'provider'`,
    [userId],
  );

  return result.rows[0].id;
}

async function insertService(providerId, categoryId, title, description, priceMinor, status = 'active', currency = 'TRY') {
  const result = await databaseClient.query(
    `INSERT INTO services (provider_id, category_id, title, description, price_minor, currency, status)
     VALUES ($1, $2, $3, $4, $5, $7, $6) RETURNING id`,
    [providerId, categoryId, title, description, priceMinor, status, currency],
  );
  return result.rows[0].id;
}

async function insertLocation(city, latitude, longitude, district = null) {
  const result = await databaseClient.query(
    `INSERT INTO locations (country_code, city, district, latitude, longitude)
     VALUES ('AU', $1, $2, $3, $4) RETURNING id`,
    [city, district, latitude, longitude],
  );
  return result.rows[0].id;
}

async function insertServiceArea(providerId, locationId, radiusKm) {
  await databaseClient.query(
    `INSERT INTO provider_service_areas (provider_id, location_id, radius_km) VALUES ($1, $2, $3)`,
    [providerId, locationId, radiusKm],
  );
}

async function insertAvailability(providerId, dayOfWeek, startTime, endTime, validFrom = null, validUntil = null) {
  await databaseClient.query(
    `INSERT INTO availability (provider_id, day_of_week, start_time, end_time, valid_from, valid_until)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [providerId, dayOfWeek, startTime, endTime, validFrom, validUntil],
  );
}

async function installFixtures() {
  const sydney = await insertLocation('Sydney', -33.8688, 151.2093);
  const melbourne = await insertLocation('Melbourne', -37.8136, 144.9631);

  const unverified = await insertProvider('Unverified Co', 'unverified', 0, 0);
  const pending = await insertProvider('Pending Co', 'pending', 3, 5);
  const verified = await insertProvider('Verified Co', 'verified', 4.5, 10);
  const rejected = await insertProvider('Rejected Co', 'rejected', 0, 0);
  const suspended = await insertProvider('Suspended Co', 'suspended', 0, 0);
  const farAway = await insertProvider('Far Away Co', 'verified', 5, 3);
  const cleaner = await insertProvider('Sparkle Cleaning', 'verified', 4, 8);
  fixtures.verifiedProviderId = verified;

  fixtures.unverifiedService = await insertService(
    unverified, categoryElectrician.id, 'Unverified Electrician Callout', 'Basic callout service', 3000,
  );
  fixtures.pendingService = await insertService(
    pending, categoryElectrician.id, 'Pending Electrician Callout', 'Basic callout service', 4000,
  );
  fixtures.verifiedService = await insertService(
    verified, categoryElectrician.id, 'Verified Home Rewire', 'Full home rewiring service', 5000,
  );
  fixtures.rejectedService = await insertService(
    rejected, categoryElectrician.id, 'Rejected Electrician Callout', 'Basic callout service', 6000,
  );
  fixtures.suspendedService = await insertService(
    suspended, categoryElectrician.id, 'Suspended Electrician Callout', 'Basic callout service', 7000,
  );
  fixtures.draftService = await insertService(
    verified, categoryElectrician.id, 'Draft Rewire Job', 'Not yet published', 5500, 'draft',
  );
  fixtures.percentService = await insertService(
    verified, categoryElectrician.id, '10% off wiring inspection', 'Seasonal discount', 4500,
  );
  fixtures.plainTenService = await insertService(
    verified, categoryElectrician.id, '10 amp wiring inspection', 'Standard inspection', 4600,
  );
  fixtures.underscoreService = await insertService(
    verified, categoryElectrician.id, 'Group_A Rewire', 'Bulk rewiring job', 4700,
  );
  fixtures.underscoreDecoyService = await insertService(
    verified, categoryElectrician.id, 'GroupXA Rewire', 'Unrelated rewiring job', 4800,
  );
  fixtures.cleaningService = await insertService(
    cleaner, categoryCleaning.id, 'Home Deep Cleaning', 'Full apartment cleaning', 2000,
  );
  fixtures.farAwayService = await insertService(
    farAway, categoryElectrician.id, 'Melbourne Rewire', 'Full home rewiring service', 5100,
  );

  await insertServiceArea(verified, sydney, 20);
  await insertServiceArea(farAway, melbourne, 20);

  // 2024-01-01 is a Monday (day_of_week 1), matching EXTRACT(DOW) used in search.repository.js.
  await insertAvailability(verified, 1, '09:00', '17:00');

  const sydneyInner = await insertLocation('Sydney Inner', -33.88, 151.21, 'Inner West');
  const sydneyOuter = await insertLocation('Sydney Outer', -33.95, 151.15, 'Sutherland');

  const multiAreaProvider = await insertProvider('Multi Area Co', 'verified', 4, 6);
  fixtures.multiAreaService = await insertService(
    multiAreaProvider, categoryElectrician.id, 'Wide Coverage Electrician', 'Covers two overlapping suburbs', 4300,
  );
  await insertServiceArea(multiAreaProvider, sydneyInner, 10);
  await insertServiceArea(multiAreaProvider, sydneyOuter, 20);

  const boundedProvider = await insertProvider('Bounded Window Co', 'verified', 4, 4);
  fixtures.boundedService = await insertService(
    boundedProvider, categoryElectrician.id, 'Two Week Window Service', 'Available for a fixed campaign window', 4400,
  );
  // 2024-01-08 is also a Monday; valid_from and valid_until are both set to it to test the boundary.
  await insertAvailability(boundedProvider, 1, '09:00', '17:00', '2024-01-08', '2024-01-08');

  const backslashProvider = await insertProvider('Backslash Co', 'verified', 4, 2);
  fixtures.backslashService = await insertService(
    backslashProvider, categoryElectrician.id, 'Emergency Repair \\ Install', 'Same-day fuse box service', 4900,
  );

  // Location IDs the matched-location tests assert on.
  fixtures.sydneyLocationId = sydney;
  fixtures.sydneyInnerLocationId = sydneyInner;
  fixtures.sydneyOuterLocationId = sydneyOuter;
}

beforeAll(async () => {
  await installTestSchema();
  await installFixtures();
});

afterAll(async () => {
  await closePool();

  if (databaseClient) {
    await databaseClient.query('SET search_path TO public');
    await databaseClient.query(`DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`);
    await databaseClient.end();
  }
});

function baseFilters(overrides = {}) {
  return { page: 1, limit: 20, sort: 'newest', ...overrides };
}

describe('search.repository provider visibility', () => {
  test('default results exclude rejected and suspended providers but keep unverified, pending, and verified', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id }));
    const ids = result.items.map((item) => item.serviceId);

    expect(ids).toEqual(expect.arrayContaining([
      fixtures.unverifiedService,
      fixtures.pendingService,
      fixtures.verifiedService,
    ]));
    expect(ids).not.toContain(fixtures.rejectedService);
    expect(ids).not.toContain(fixtures.suspendedService);
  });

  test('an explicit verificationStatus=rejected request returns an empty result, not an error', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, verificationStatus: 'rejected' }));
    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
  });

  test('an explicit verificationStatus=suspended request also returns an empty result', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, verificationStatus: 'suspended' }));
    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
  });

  test('verificationStatus=verified narrows to verified providers only', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, verificationStatus: 'verified' }));
    const ids = result.items.map((item) => item.serviceId);

    expect(ids).not.toContain(fixtures.unverifiedService);
    expect(ids).not.toContain(fixtures.pendingService);
    expect(ids).toContain(fixtures.verifiedService);
    expect(result.items.every((item) => item.verificationStatus === 'verified')).toBe(true);
  });

  test('operational suspension removes a provider from discovery and restoration returns it', async () => {
    const providerId = await insertProvider('Operational Probe Co', 'verified', 4, 1);
    const serviceId = await insertService(
      providerId,
      categoryElectrician.id,
      'Operational Probe Wiring',
      'A dedicated visibility test service',
      4200,
    );

    const keywordIds = async () => {
      const result = await search(baseFilters({ q: 'Operational Probe Wiring', limit: 50 }));
      return result.items.map((item) => item.serviceId);
    };

    try {
      expect(await keywordIds()).toContain(serviceId);

      await databaseClient.query(
        `UPDATE providers SET operational_status = 'suspended' WHERE id = $1`,
        [providerId],
      );

      expect(await keywordIds()).not.toContain(serviceId);

      const byCategory = await search(baseFilters({
        categoryId: categoryElectrician.id,
        limit: 50,
      }));
      expect(byCategory.items.map((item) => item.serviceId)).not.toContain(serviceId);

      await databaseClient.query(
        `UPDATE providers SET operational_status = 'active' WHERE id = $1`,
        [providerId],
      );

      expect(await keywordIds()).toContain(serviceId);
    } finally {
      await databaseClient.query(
        `UPDATE services SET status = 'inactive' WHERE id = $1`,
        [serviceId],
      );
    }
  });

  test('an inactive owner account or missing Provider role removes a service from discovery', async () => {
    const providerId = await insertProvider('Eligibility Probe Co', 'verified', 4, 1);
    const serviceId = await insertService(
      providerId,
      categoryElectrician.id,
      'Eligibility Probe Wiring',
      'A dedicated account and role test service',
      4300,
    );
    const owner = await databaseClient.query(
      `SELECT user_id FROM providers WHERE id = $1`,
      [providerId],
    );
    const userId = owner.rows[0].user_id;

    const keywordIds = async () => {
      const result = await search(baseFilters({ q: 'Eligibility Probe Wiring', limit: 50 }));
      return result.items.map((item) => item.serviceId);
    };

    try {
      expect(await keywordIds()).toContain(serviceId);

      await databaseClient.query(
        `UPDATE users SET account_status = 'suspended' WHERE id = $1`,
        [userId],
      );
      expect(await keywordIds()).not.toContain(serviceId);

      await databaseClient.query(
        `UPDATE users SET account_status = 'active' WHERE id = $1`,
        [userId],
      );
      expect(await keywordIds()).toContain(serviceId);

      await databaseClient.query(
        `DELETE FROM user_roles
         WHERE user_id = $1
           AND role_id = (SELECT id FROM roles WHERE code = 'provider')`,
        [userId],
      );
      expect(await keywordIds()).not.toContain(serviceId);
    } finally {
      await databaseClient.query(
        `UPDATE services SET status = 'inactive' WHERE id = $1`,
        [serviceId],
      );
    }
  });
});

describe('search.repository service status', () => {
  test('excludes non-active services regardless of provider verification status', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, limit: 50 }));
    expect(result.items.map((item) => item.serviceId)).not.toContain(fixtures.draftService);
  });
});

describe('search.repository keyword search', () => {
  test('matches by service title and by category name', async () => {
    const byTitle = await search(baseFilters({ q: 'Home Rewire' }));
    expect(byTitle.items.map((item) => item.serviceId)).toContain(fixtures.verifiedService);

    const byCategoryName = await search(baseFilters({ q: 'cleaning' }));
    expect(byCategoryName.items.map((item) => item.serviceId)).toContain(fixtures.cleaningService);
  });

  test('matches by service description when the title does not contain the term', async () => {
    const result = await search(baseFilters({ q: 'apartment' }));
    expect(result.items.map((item) => item.serviceId)).toContain(fixtures.cleaningService);
  });

  test('treats a literal % in the search term as a literal character, not a wildcard', async () => {
    const result = await search(baseFilters({ q: '10%' }));
    const ids = result.items.map((item) => item.serviceId);

    expect(ids).toContain(fixtures.percentService);
    expect(ids).not.toContain(fixtures.plainTenService);
  });

  test('treats a literal _ in the search term as a literal character, not a single-character wildcard', async () => {
    const result = await search(baseFilters({ q: 'Group_A' }));
    const ids = result.items.map((item) => item.serviceId);

    expect(ids).toContain(fixtures.underscoreService);
    expect(ids).not.toContain(fixtures.underscoreDecoyService);
  });

  test('treats a literal backslash in the search term as a literal character', async () => {
    const result = await search(baseFilters({ q: 'Repair \\ Install' }));
    expect(result.items.map((item) => item.serviceId)).toContain(fixtures.backslashService);
  });
});

describe('search.repository price and rating filters', () => {
  test('minPrice and maxPrice narrow results to that price range', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, minPrice: 4000, maxPrice: 5000, limit: 50 }));
    const prices = result.items.map((item) => item.priceMinor);

    expect(prices.every((price) => price >= 4000 && price <= 5000)).toBe(true);
    expect(prices).toContain(4000);
    expect(prices).toContain(5000);
  });

  test('minRating excludes providers rated below the floor', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, minRating: 4, limit: 50 }));
    const ids = result.items.map((item) => item.serviceId);

    expect(ids).not.toContain(fixtures.pendingService);
    expect(result.items.every((item) => item.ratingAverage >= 4)).toBe(true);
  });
});

describe(
  'search.repository location-based search',
  () => {
    const selectedPoint = {
      lat: -33.873,
      lng: 151.206,
    };

    test('matches providers from a selected coordinate that is not stored in locations', async () => {
      const storedLocation =
        await databaseClient.query(
          `
            SELECT id
            FROM locations
            WHERE latitude = $1
              AND longitude = $2
          `,
          [
            selectedPoint.lat,
            selectedPoint.lng,
          ],
        );

      expect(
        storedLocation.rowCount,
      ).toBe(0);

      const result = await search(
        baseFilters({
          categoryId:
            categoryElectrician.id,
          ...selectedPoint,
          radiusKm: 50,
          limit: 50,
        }),
      );

      const ids = result.items.map(
        (item) => item.serviceId,
      );

      expect(ids).toContain(
        fixtures.verifiedService,
      );

      expect(ids).not.toContain(
        fixtures.farAwayService,
      );

      const match = result.items.find(
        (item) =>
          item.serviceId ===
          fixtures.verifiedService,
      );

      expect(match).toBeDefined();

      expect(
        match.distanceKm,
      ).not.toBeNull();

      expect(
        match.distanceKm,
      ).toBeLessThan(20);
    });

    test('returns an empty result when no provider covers the selected coordinate', async () => {
      const result = await search(
        baseFilters({
          categoryId:
            categoryElectrician.id,
          lat: -31.9523,
          lng: 115.8613,

          radiusKm: 50,
          limit: 50,
        }),
      );

      expect(result.items).toEqual([]);
      expect(result.total).toBe(0);
    });

    test('does not let a large user radius bypass provider service coverage', async () => {
      const result = await search(
        baseFilters({
          categoryId:
            categoryElectrician.id,
          lat: -35.2809,
          lng: 149.13,

          radiusKm: 1000,
          limit: 50,
        }),
      );

      expect(result.items).toEqual([]);
      expect(result.total).toBe(0);
    });

    test('applies the user radius when it is smaller than provider coverage', async () => {
      const result = await search(
        baseFilters({
          categoryId:
            categoryElectrician.id,
          ...selectedPoint,
          radiusKm: 0.1,
          limit: 50,
        }),
      );

      expect(result.items).toEqual([]);
      expect(result.total).toBe(0);
    });

    test('a provider with overlapping service areas appears once at the nearest distance', async () => {
      const result = await search(
        baseFilters({
          ...selectedPoint,
          radiusKm: 50,
          limit: 50,
        }),
      );

      const matches =
        result.items.filter(
          (item) =>
            item.serviceId ===
            fixtures.multiAreaService,
        );

      expect(matches).toHaveLength(1);

      expect(
        matches[0].distanceKm,
      ).not.toBeNull();

      expect(
        matches[0].distanceKm,
      ).toBeLessThan(5);
    });
  },
);

describe('search.repository availability filters', () => {
  test('includes a provider available on that day and within the time window', async () => {
    const result = await search(baseFilters({ availableOn: '2024-01-01', availableTime: '10:00', limit: 50 }));
    expect(result.items.map((item) => item.serviceId)).toContain(fixtures.verifiedService);
  });

  test('excludes a provider outside their available time window', async () => {
    const result = await search(baseFilters({ availableOn: '2024-01-01', availableTime: '20:00', limit: 50 }));
    expect(result.items.map((item) => item.serviceId)).not.toContain(fixtures.verifiedService);
  });

  test('excludes a provider on a day with no availability row', async () => {
    // 2024-01-07 is a Sunday (day_of_week 0); the fixture provider only has a Monday row.
    const result = await search(baseFilters({ availableOn: '2024-01-07', limit: 50 }));
    expect(result.items.map((item) => item.serviceId)).not.toContain(fixtures.verifiedService);
  });

  test('includes a provider on the exact valid_from/valid_until boundary day', async () => {
    const result = await search(baseFilters({ availableOn: '2024-01-08', availableTime: '10:00', limit: 50 }));
    expect(result.items.map((item) => item.serviceId)).toContain(fixtures.boundedService);
  });

  test('excludes a provider just before valid_from and just after valid_until', async () => {
    const before = await search(baseFilters({ availableOn: '2024-01-01', availableTime: '10:00', limit: 50 }));
    const after = await search(baseFilters({ availableOn: '2024-01-15', availableTime: '10:00', limit: 50 }));

    expect(before.items.map((item) => item.serviceId)).not.toContain(fixtures.boundedService);
    expect(after.items.map((item) => item.serviceId)).not.toContain(fixtures.boundedService);
  });
});

describe('search.repository sorting and pagination', () => {
  test('sort=price_asc returns matching services in ascending price order', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, sort: 'price_asc', limit: 50 }));
    const prices = result.items.map((item) => item.priceMinor);
    const sorted = [...prices].sort((a, b) => a - b);

    expect(prices).toEqual(sorted);
  });

  test('sort=price_desc returns matching services in descending price order', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, sort: 'price_desc', limit: 50 }));
    const prices = result.items.map((item) => item.priceMinor);
    const sorted = [...prices].sort((a, b) => b - a);

    expect(prices).toEqual(sorted);
  });

  test('sort=rating_desc returns matching services in descending provider rating order', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, sort: 'rating_desc', limit: 50 }));
    const ratings = result.items.map((item) => item.ratingAverage);
    const sorted = [...ratings].sort((a, b) => b - a);

    expect(ratings).toEqual(sorted);
  });

  test('sort=newest returns matching services in descending created-at order', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, sort: 'newest', limit: 50 }));
    const timestamps = result.items.map((item) => new Date(item.createdAt).getTime());
    const sorted = [...timestamps].sort((a, b) => b - a);

    expect(timestamps).toEqual(sorted);
  });

  test('sort=distance_asc returns matching services in ascending distance order', async () => {
    const result = await search(baseFilters({ lat: -33.87, lng: 151.2, radiusKm: 50, sort: 'distance_asc', limit: 50 }));
    const distances = result.items.map((item) => item.distanceKm);
    const sorted = [...distances].sort((a, b) => a - b);

    expect(distances).toEqual(sorted);
    expect(distances.length).toBeGreaterThan(0);
  });

  test('paging through every page covers each match exactly once', async () => {
    const limit = 3;
    const first = await search(baseFilters({ categoryId: categoryElectrician.id, limit, page: 1 }));
    const pageCount = Math.ceil(first.total / limit);

    const seenIds = [];
    for (let page = 1; page <= pageCount; page += 1) {
      const result = await search(baseFilters({ categoryId: categoryElectrician.id, limit, page }));
      expect(result.total).toBe(first.total);
      seenIds.push(...result.items.map((item) => item.serviceId));
    }

    expect(seenIds).toHaveLength(first.total);
    expect(new Set(seenIds).size).toBe(first.total);
  });
});

describe('search.repository categorySlug filter', () => {
  test('categorySlug narrows results to that category, same as categoryId', async () => {
    const result = await search(baseFilters({ categorySlug: 'cleaning' }));
    const ids = result.items.map((item) => item.serviceId);

    expect(ids).toContain(fixtures.cleaningService);
    expect(ids).not.toContain(fixtures.verifiedService);
  });

  test('categorySlug is bound as a query parameter, not interpolated into the SQL text', async () => {
    const result = await search(baseFilters({ categorySlug: "electrician' OR '1'='1" }));

    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
  });
});

// Mirrors the spherical law of cosines used in search.repository.js, so the test
// recomputes the distance independently instead of trusting the same SQL twice.
function distanceKmBetween(latA, lngA, latB, lngB) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const cosine = Math.cos(toRadians(latA)) * Math.cos(toRadians(latB)) * Math.cos(toRadians(lngB) - toRadians(lngA))
    + Math.sin(toRadians(latA)) * Math.sin(toRadians(latB));

  return 6371 * Math.acos(Math.min(1, Math.max(-1, cosine)));
}

describe('search.repository matched location', () => {
  const searchPoint = { lat: -33.87, lng: 151.2 };

  test('returns the matched service area with its metadata and numeric coordinates', async () => {
    const result = await search(baseFilters({ ...searchPoint, radiusKm: 50, limit: 50 }));
    const match = result.items.find((item) => item.serviceId === fixtures.verifiedService);

    expect(match.matchedLocation).toEqual({
      locationId: fixtures.sydneyLocationId,
      countryCode: 'AU',
      city: 'Sydney',
      district: null,
      latitude: -33.8688,
      longitude: 151.2093,
    });
    expect(typeof match.matchedLocation.latitude).toBe('number');
    expect(typeof match.matchedLocation.longitude).toBe('number');
  });

  test('distanceKm is the distance to the returned matchedLocation', async () => {
    const result = await search(baseFilters({ ...searchPoint, radiusKm: 50, limit: 50 }));

    expect(result.items.length).toBeGreaterThan(0);
    for (const item of result.items) {
      const expected = distanceKmBetween(
        searchPoint.lat,
        searchPoint.lng,
        item.matchedLocation.latitude,
        item.matchedLocation.longitude,
      );

      expect(item.distanceKm).toBeCloseTo(expected, 3);
    }
  });

  test('a provider with several covering areas reports the nearest one', async () => {
    const result = await search(baseFilters({ ...searchPoint, radiusKm: 50, limit: 50 }));
    const match = result.items.find((item) => item.serviceId === fixtures.multiAreaService);

    expect(match.matchedLocation).toMatchObject({
      locationId: fixtures.sydneyInnerLocationId,
      city: 'Sydney Inner',
      district: 'Inner West',
    });
    expect(match.matchedLocation.locationId).not.toBe(fixtures.sydneyOuterLocationId);
  });

  test('a provider with several covering areas still returns one row per service', async () => {
    const result = await search(baseFilters({ ...searchPoint, radiusKm: 50, limit: 50 }));
    const ids = result.items.map((item) => item.serviceId);

    expect(ids.filter((id) => id === fixtures.multiAreaService)).toHaveLength(1);
    expect(new Set(ids).size).toBe(ids.length);
    expect(result.total).toBe(ids.length);
  });

  test('matchedLocation is null when lat and lng are not supplied', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, limit: 50 }));

    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.every((item) => item.matchedLocation === null)).toBe(true);
    expect(result.items.every((item) => item.distanceKm === null)).toBe(true);
  });
});

// Runs last so the extra services below cannot change the counts asserted above.
describe('search.repository currency-aware price comparison', () => {
  const extra = {};

  beforeAll(async () => {
    extra.audService = await insertService(
      fixtures.verifiedProviderId, categoryElectrician.id, 'AUD Switchboard Check', 'Switchboard safety check', 4500, 'active', 'AUD',
    );
    extra.jpyService = await insertService(
      fixtures.verifiedProviderId, categoryElectrician.id, 'JPY Socket Repair', 'Socket repair', 4500, 'active', 'JPY',
    );
  });

  afterAll(async () => {
    await databaseClient.query('DELETE FROM services WHERE id = ANY($1::uuid[])', [[extra.audService, extra.jpyService]]);
  });

  test('a price range without a currency only matches TRY services', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, minPrice: 4000, maxPrice: 5000, limit: 50 }));
    const ids = result.items.map((item) => item.serviceId);

    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.every((item) => item.currency === 'TRY')).toBe(true);
    expect(ids).not.toContain(extra.audService);
    expect(ids).not.toContain(extra.jpyService);
  });

  test('a price range in another currency only matches services in that currency', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, minPrice: 4000, maxPrice: 5000, currency: 'AUD', limit: 50 }));

    expect(result.items.map((item) => item.serviceId)).toEqual([extra.audService]);
    expect(result.total).toBe(1);
  });

  test('price sorting lists the requested currency first and never interleaves currencies', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, sort: 'price_asc', currency: 'AUD', limit: 50 }));
    const currencies = result.items.map((item) => item.currency);

    expect(currencies[0]).toBe('AUD');
    // Each currency forms one contiguous block.
    const blocks = currencies.filter((code, index) => index === 0 || code !== currencies[index - 1]);
    expect(new Set(blocks).size).toBe(blocks.length);
    for (const code of blocks) {
      const prices = result.items.filter((item) => item.currency === code).map((item) => item.priceMinor);
      expect(prices).toEqual([...prices].sort((a, b) => a - b));
    }
  });

  test('price sorting without a currency lists TRY first', async () => {
    const result = await search(baseFilters({ categoryId: categoryElectrician.id, sort: 'price_desc', limit: 50 }));
    const currencies = result.items.map((item) => item.currency);
    const tryPrices = result.items.filter((item) => item.currency === 'TRY').map((item) => item.priceMinor);

    expect(currencies[0]).toBe('TRY');
    expect(currencies.slice(0, tryPrices.length).every((code) => code === 'TRY')).toBe(true);
    expect(tryPrices).toEqual([...tryPrices].sort((a, b) => b - a));
  });
});
