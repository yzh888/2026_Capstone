const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { getDatabaseConfig } = require('../../src/config/env');

const dataPath = path.resolve(
  __dirname,
  '../frontend-dev-seeds/search-providers.json',
);

function readSeedData() {
  const contents = fs.readFileSync(dataPath, 'utf8');
  const data = JSON.parse(contents);

  if (!data || !Array.isArray(data.providers)) {
    throw new Error('Seed JSON must contain a providers array.');
  }

  return data.providers;
}

async function findRoleId(client, roleCode) {
  const result = await client.query(
    'SELECT id FROM roles WHERE code = $1',
    [roleCode],
  );

  if (!result.rows[0]) {
    throw new Error(
      `Required role is not seeded: ${roleCode}. Run npm run db:seed first.`,
    );
  }

  return result.rows[0].id;
}

async function findCategoryId(client, categorySlug) {
  const result = await client.query(
    `
      SELECT id
      FROM categories
      WHERE slug = $1
        AND is_active = TRUE
    `,
    [categorySlug],
  );

  if (!result.rows[0]) {
    throw new Error(
      `Required active category is not seeded: ${categorySlug}`,
    );
  }

  return result.rows[0].id;
}

async function upsertUser(client, provider) {
  await client.query(
    `
      INSERT INTO users (
        id,
        email,
        phone,
        display_name,
        account_status
      )
      VALUES ($1, $2, $3, $4, 'active')
      ON CONFLICT (id) DO UPDATE
      SET
        email = EXCLUDED.email,
        phone = EXCLUDED.phone,
        display_name = EXCLUDED.display_name,
        account_status = EXCLUDED.account_status,
        updated_at = NOW()
    `,
    [
      provider.userId,
      provider.email.toLowerCase().trim(),
      provider.phone ?? null,
      provider.displayName,
    ],
  );
}

async function assignProviderRole(client, userId, roleId) {
  await client.query(
    `
      INSERT INTO user_roles (user_id, role_id)
      VALUES ($1, $2)
      ON CONFLICT (user_id, role_id) DO NOTHING
    `,
    [userId, roleId],
  );
}

async function upsertProviderProfile(client, provider) {
  await client.query(
    `
      INSERT INTO providers (
        id,
        user_id,
        business_name,
        profile_description,
        experience_years,
        verification_status,
        rating_average,
        rating_count
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (id) DO UPDATE
      SET
        business_name = EXCLUDED.business_name,
        profile_description = EXCLUDED.profile_description,
        experience_years = EXCLUDED.experience_years,
        verification_status = EXCLUDED.verification_status,
        rating_average = EXCLUDED.rating_average,
        rating_count = EXCLUDED.rating_count,
        updated_at = NOW()
    `,
    [
      provider.providerId,
      provider.userId,
      provider.businessName,
      provider.profileDescription,
      provider.experienceYears,
      provider.verificationStatus,
      provider.ratingAverage,
      provider.ratingCount,
    ],
  );
}

async function upsertLocation(client, provider) {
  const location = provider.location;

  await client.query(
    `
      INSERT INTO locations (
        id,
        country_code,
        city,
        district,
        address,
        latitude,
        longitude
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (id) DO UPDATE
      SET
        country_code = EXCLUDED.country_code,
        city = EXCLUDED.city,
        district = EXCLUDED.district,
        address = EXCLUDED.address,
        latitude = EXCLUDED.latitude,
        longitude = EXCLUDED.longitude,
        updated_at = NOW()
    `,
    [
      provider.locationId,
      location.countryCode,
      location.city,
      location.district,
      location.address,
      location.latitude,
      location.longitude,
    ],
  );
}

async function upsertServiceArea(client, provider) {
  await client.query(
    `
      INSERT INTO provider_service_areas (
        provider_id,
        location_id,
        radius_km
      )
      VALUES ($1, $2, $3)
      ON CONFLICT (provider_id, location_id) DO UPDATE
      SET radius_km = EXCLUDED.radius_km
    `,
    [
      provider.providerId,
      provider.locationId,
      provider.location.radiusKm,
    ],
  );
}

async function upsertService(client, provider, categoryId) {
  const service = provider.service;

  await client.query(
    `
      INSERT INTO services (
        id,
        provider_id,
        category_id,
        title,
        description,
        price_minor,
        currency,
        skills,
        status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
      ON CONFLICT (id) DO UPDATE
      SET
        provider_id = EXCLUDED.provider_id,
        category_id = EXCLUDED.category_id,
        title = EXCLUDED.title,
        description = EXCLUDED.description,
        price_minor = EXCLUDED.price_minor,
        currency = EXCLUDED.currency,
        skills = EXCLUDED.skills,
        status = EXCLUDED.status,
        updated_at = NOW()
    `,
    [
      provider.serviceId,
      provider.providerId,
      categoryId,
      service.title,
      service.description,
      service.priceMinor,
      service.currency,
      service.skills,
    ],
  );
}

async function replaceAvailability(client, provider) {
  const availability = provider.availability;

  await client.query(
    'DELETE FROM availability WHERE provider_id = $1',
    [provider.providerId],
  );

  for (const dayOfWeek of availability.days) {
    await client.query(
      `
        INSERT INTO availability (
          provider_id,
          day_of_week,
          start_time,
          end_time,
          timezone,
          is_available
        )
        VALUES ($1, $2, $3, $4, $5, TRUE)
      `,
      [
        provider.providerId,
        dayOfWeek,
        availability.startTime,
        availability.endTime,
        availability.timezone,
      ],
    );
  }
}

async function seedProvider(client, provider, providerRoleId) {
  const categoryId = await findCategoryId(
    client,
    provider.service.categorySlug,
  );

  await upsertUser(client, provider);
  await assignProviderRole(client, provider.userId, providerRoleId);
  await upsertProviderProfile(client, provider);
  await upsertLocation(client, provider);
  await upsertServiceArea(client, provider);
  await upsertService(client, provider, categoryId);
  await replaceAvailability(client, provider);
}

async function seedSearchProviders() {
  const providers = readSeedData();
  const client = new Client(getDatabaseConfig());

  await client.connect();

  try {
    await client.query('BEGIN');

    // Prevent two copies of this loader running at the same time.
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('workshop_ai_search_provider_seed'))",
    );

    const providerRoleId = await findRoleId(client, 'provider');

    for (const provider of providers) {
      await seedProvider(client, provider, providerRoleId);
      console.log(`Seeded provider: ${provider.businessName}`);
    }

    await client.query('COMMIT');
    console.log(`Search provider seed completed: ${providers.length} providers.`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  seedSearchProviders().catch((error) => {
    console.error('Search provider seeding failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { seedSearchProviders };