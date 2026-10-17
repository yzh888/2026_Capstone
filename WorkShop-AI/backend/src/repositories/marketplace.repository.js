const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

function mapCategory(row) {
  if (!row) return null;
  return {
    id: row.id,
    parentId: row.parent_id,
    name: row.name,
    slug: row.slug,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapService(row) {
  if (!row) return null;
  return {
    id: row.id,
    providerId: row.provider_id,
    categoryId: row.category_id,
    title: row.title,
    description: row.description,
    priceMinor: Number(row.price_minor),
    currency: row.currency,
    skills: row.skills,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLocation(row) {
  if (!row) return null;
  return {
    id: row.id,
    countryCode: row.country_code,
    city: row.city,
    district: row.district,
    address: row.address,
    latitude: row.latitude === null ? null : Number(row.latitude),
    longitude: row.longitude === null ? null : Number(row.longitude),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapServiceArea(row) {
  if (!row) return null;
  return {
    id: row.id,
    providerId: row.provider_id,
    locationId: row.location_id,
    radiusKm: Number(row.radius_km),
    createdAt: row.created_at,
    location: row.location_city
      ? {
        countryCode: row.location_country_code,
        city: row.location_city,
        district: row.location_district,
      }
      : undefined,
  };
}

function mapAvailability(row) {
  if (!row) return null;
  return {
    id: row.id,
    providerId: row.provider_id,
    dayOfWeek: row.day_of_week,
    startTime: row.start_time,
    endTime: row.end_time,
    timezone: row.timezone,
    validFrom: row.valid_from,
    validUntil: row.valid_until,
    isAvailable: row.is_available,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listCategories({ page, limit, active }, client) {
  const conditions = [];
  const values = [];
  if (active !== undefined) {
    values.push(active);
    conditions.push(`is_active = $${values.length}`);
  }
  values.push(limit, (page - 1) * limit);
  const result = await queryable(client).query(
    `
      SELECT *, COUNT(*) OVER()::INTEGER AS total_count
      FROM categories
      ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY name ASC, id ASC
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `,
    values,
  );
  return {
    items: result.rows.map(mapCategory),
    total: result.rows[0]?.total_count || 0,
  };
}

async function findCategoryById(id, client) {
  const result = await queryable(client).query('SELECT * FROM categories WHERE id = $1', [id]);
  return mapCategory(result.rows[0]);
}

async function createService(client, providerId, service) {
  const result = await queryable(client).query(
    `
      INSERT INTO services
        (provider_id, category_id, title, description, price_minor, currency, skills, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `,
    [
      providerId,
      service.categoryId,
      service.title,
      service.description,
      service.priceMinor,
      service.currency || 'TRY',
      service.skills || [],
      service.status || 'draft',
    ],
  );
  return mapService(result.rows[0]);
}

const publicServiceProviderEligibility = `
  EXISTS (
    SELECT 1
    FROM providers p
    JOIN users u ON u.id = p.user_id
    WHERE p.id = s.provider_id
      AND p.operational_status = 'active'
      AND p.verification_status NOT IN ('rejected', 'suspended')
      AND u.account_status = 'active'
      AND EXISTS (
        SELECT 1
        FROM user_roles ur
        JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = u.id
          AND r.code = 'provider'
      )
  )
`;

async function findServiceById(id, client) {
  const result = await queryable(client).query(
    'SELECT * FROM services WHERE id = $1',
    [id],
  );
  return mapService(result.rows[0]);
}

async function findPublicServiceById(id, client) {
  const result = await queryable(client).query(
    `
      SELECT s.*
      FROM services s
      WHERE s.id = $1
        AND s.status = 'active'
        AND ${publicServiceProviderEligibility}
    `,
    [id],
  );
  return mapService(result.rows[0]);
}

async function listServices(filters, client) {
  const conditions = [];
  const values = [];
  const columnFilters = {
    categoryId: 's.category_id',
    providerId: 's.provider_id',
    status: 's.status',
  };

  for (const [field, column] of Object.entries(columnFilters)) {
    if (filters[field] !== undefined) {
      values.push(filters[field]);
      conditions.push(`${column} = $${values.length}`);
    }
  }

  if (filters.publicOnly === true) {
    conditions.push("s.status = 'active'");
    conditions.push(publicServiceProviderEligibility);
  }

  values.push(filters.limit, (filters.page - 1) * filters.limit);
  const result = await queryable(client).query(
    `
      SELECT s.*, COUNT(*) OVER()::INTEGER AS total_count
      FROM services s
      ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `,
    values,
  );

  return {
    items: result.rows.map(mapService),
    total: result.rows[0]?.total_count || 0,
  };
}

async function updateService(id, changes, client) {
  const columnMap = {
    categoryId: 'category_id',
    title: 'title',
    description: 'description',
    priceMinor: 'price_minor',
    currency: 'currency',
    skills: 'skills',
    status: 'status',
  };
  const entries = Object.entries(changes).filter(([, value]) => value !== undefined);
  const assignments = entries.map(([field], index) => `${columnMap[field]} = $${index + 2}`);
  const result = await queryable(client).query(
    `UPDATE services SET ${assignments.join(', ')} WHERE id = $1 RETURNING *`,
    [id, ...entries.map(([, value]) => value)],
  );
  return mapService(result.rows[0]);
}

async function createLocation(location, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO locations (country_code, city, district, address, latitude, longitude)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `,
    [
      location.countryCode,
      location.city,
      location.district ?? null,
      location.address ?? null,
      location.latitude ?? null,
      location.longitude ?? null,
    ],
  );
  return mapLocation(result.rows[0]);
}

async function createOrFindPrivateLocation(
  ownerUserId,
  location,
  client,
) {
  const database = queryable(client);

  const insertion =
    await database.query(
      `
        INSERT INTO locations (
          country_code,
          city,
          district,
          address,
          latitude,
          longitude,
          geocoding_provider,
          external_place_id,
          visibility,
          owner_user_id
        )
        VALUES (
          $1,
          $2,
          $3,
          $4,
          $5,
          $6,
          $7,
          $8,
          'private',
          $9
        )
        ON CONFLICT (
          owner_user_id,
          geocoding_provider,
          external_place_id
        )
        WHERE visibility = 'private'
          AND external_place_id IS NOT NULL
        DO NOTHING
        RETURNING *
      `,
      [
        location.countryCode,
        location.city,
        location.district ?? null,
        location.address,
        location.latitude,
        location.longitude,
        location.geocodingProvider,
        location.externalPlaceId,
        ownerUserId,
      ],
    );

  if (insertion.rows[0]) {
    return {
      location:
        mapLocation(insertion.rows[0]),
      created: true,
    };
  }

  const existing =
    await database.query(
      `
        SELECT *
        FROM locations
        WHERE owner_user_id = $1
          AND geocoding_provider = $2
          AND external_place_id = $3
          AND visibility = 'private'
        LIMIT 1
      `,
      [
        ownerUserId,
        location.geocodingProvider,
        location.externalPlaceId,
      ],
    );

  return {
    location:
      mapLocation(existing.rows[0]),
    created: false,
  };
}

async function findLocationById(id, client) {
  const result = await queryable(client).query(
    'SELECT * FROM locations WHERE id = $1',
    [id],
  );

  return mapLocation(result.rows[0]);
}

async function findLocationsByIds(ids, client) {
  if (!Array.isArray(ids) || ids.length === 0) {
    return [];
  }

  const uniqueIds = [
    ...new Set(
      ids.filter(Boolean),
    ),
  ];

  if (uniqueIds.length === 0) {
    return [];
  }

  const result = await queryable(client).query(
    `
      SELECT *
      FROM locations
      WHERE id = ANY($1::uuid[])
    `,
    [uniqueIds],
  );

  return result.rows.map(mapLocation);
}

async function findPublicLocationById(id, client) {
  const result = await queryable(client).query(
    `
      SELECT *
      FROM locations
      WHERE id = $1
        AND visibility = 'public'
    `,
    [id],
  );

  return mapLocation(result.rows[0]);
}

async function findLocationForUser(id, userId, client) {
  const result = await queryable(client).query(
    `
      SELECT *
      FROM locations
      WHERE id = $1
        AND (
          visibility = 'public'
          OR (
            visibility = 'private'
            AND owner_user_id = $2
          )
        )
    `,
    [id, userId],
  );

  return mapLocation(result.rows[0]);
}

async function listLocations(filters, client) {
  const conditions = ["visibility = 'public'"];
  const values = [];
  if (filters.countryCode) {
    values.push(filters.countryCode);
    conditions.push(`country_code = $${values.length}`);
  }
  if (filters.city) {
    values.push(filters.city);
    conditions.push(`LOWER(city) = LOWER($${values.length})`);
  }
  values.push(filters.limit, (filters.page - 1) * filters.limit);
  const result = await queryable(client).query(
    `
      SELECT *, COUNT(*) OVER()::INTEGER AS total_count
      FROM locations
      ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY country_code, city, district NULLS FIRST, id
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `,
    values,
  );
  return {
    items: result.rows.map(mapLocation),
    total: result.rows[0]?.total_count || 0,
  };
}

async function updateLocation(id, changes, client) {
  const columnMap = {
    countryCode: 'country_code',
    city: 'city',
    district: 'district',
    address: 'address',
    latitude: 'latitude',
    longitude: 'longitude',
  };
  const entries = Object.entries(changes).filter(([, value]) => value !== undefined);
  const assignments = entries.map(([field], index) => `${columnMap[field]} = $${index + 2}`);
  const result = await queryable(client).query(
    `UPDATE locations SET ${assignments.join(', ')} WHERE id = $1 RETURNING *`,
    [id, ...entries.map(([, value]) => value)],
  );
  return mapLocation(result.rows[0]);
}

async function createServiceArea(providerId, area, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO provider_service_areas (provider_id, location_id, radius_km)
      VALUES ($1, $2, $3)
      RETURNING *
    `,
    [providerId, area.locationId, area.radiusKm],
  );
  return mapServiceArea(result.rows[0]);
}

async function findServiceAreaById(id, client) {
  const result = await queryable(client).query(
    'SELECT * FROM provider_service_areas WHERE id = $1',
    [id],
  );
  return mapServiceArea(result.rows[0]);
}

async function listServiceAreas(providerId, { page, limit }, client) {
  const result = await queryable(client).query(
    `
      SELECT
        provider_service_areas.*,
        locations.country_code AS location_country_code,
        locations.city AS location_city,
        locations.district AS location_district,
        COUNT(*) OVER()::INTEGER AS total_count
      FROM provider_service_areas
      JOIN locations ON locations.id = provider_service_areas.location_id
      WHERE provider_service_areas.provider_id = $1
      ORDER BY provider_service_areas.created_at DESC, provider_service_areas.id
      LIMIT $2 OFFSET $3
    `,
    [providerId, limit, (page - 1) * limit],
  );
  return {
    items: result.rows.map(mapServiceArea),
    total: result.rows[0]?.total_count || 0,
  };
}

async function updateServiceArea(id, changes, client) {
  const result = await queryable(client).query(
    'UPDATE provider_service_areas SET radius_km = $2 WHERE id = $1 RETURNING *',
    [id, changes.radiusKm],
  );
  return mapServiceArea(result.rows[0]);
}

async function deleteServiceArea(id, client) {
  const result = await queryable(client).query(
    'DELETE FROM provider_service_areas WHERE id = $1 RETURNING id',
    [id],
  );
  return result.rowCount > 0;
}

async function createAvailability(providerId, availability, client) {
  const result = await queryable(client).query(
    `
      INSERT INTO availability
        (provider_id, day_of_week, start_time, end_time, timezone, valid_from, valid_until, is_available)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `,
    [
      providerId,
      availability.dayOfWeek,
      availability.startTime,
      availability.endTime,
      availability.timezone,
      availability.validFrom ?? null,
      availability.validUntil ?? null,
      availability.isAvailable ?? true,
    ],
  );
  return mapAvailability(result.rows[0]);
}

async function findAvailabilityById(id, client) {
  const result = await queryable(client).query('SELECT * FROM availability WHERE id = $1', [id]);
  return mapAvailability(result.rows[0]);
}

async function listAvailability(providerId, filters, client) {
  const values = [providerId];
  const conditions = ['provider_id = $1'];
  if (filters.available !== undefined) {
    values.push(filters.available);
    conditions.push(`is_available = $${values.length}`);
  }
  values.push(filters.limit, (filters.page - 1) * filters.limit);
  const result = await queryable(client).query(
    `
      SELECT *, COUNT(*) OVER()::INTEGER AS total_count
      FROM availability
      WHERE ${conditions.join(' AND ')}
      ORDER BY day_of_week, start_time, id
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `,
    values,
  );
  return {
    items: result.rows.map(mapAvailability),
    total: result.rows[0]?.total_count || 0,
  };
}

async function updateAvailability(id, changes, client) {
  const columnMap = {
    dayOfWeek: 'day_of_week',
    startTime: 'start_time',
    endTime: 'end_time',
    timezone: 'timezone',
    validFrom: 'valid_from',
    validUntil: 'valid_until',
    isAvailable: 'is_available',
  };
  const entries = Object.entries(changes).filter(([, value]) => value !== undefined);
  const assignments = entries.map(([field], index) => `${columnMap[field]} = $${index + 2}`);
  const result = await queryable(client).query(
    `UPDATE availability SET ${assignments.join(', ')} WHERE id = $1 RETURNING *`,
    [id, ...entries.map(([, value]) => value)],
  );
  return mapAvailability(result.rows[0]);
}

async function deleteAvailability(id, client) {
  const result = await queryable(client).query(
    'DELETE FROM availability WHERE id = $1 RETURNING id',
    [id],
  );
  return result.rowCount > 0;
}

module.exports = {
  createAvailability,
  createLocation,
  createOrFindPrivateLocation,
  createService,
  createServiceArea,
  deleteAvailability,
  deleteServiceArea,
  findAvailabilityById,
  findCategoryById,
  findLocationById,
  findLocationsByIds,
  findLocationForUser,
  findPublicLocationById,
  findServiceAreaById,
  findPublicServiceById,
  findServiceById,
  listAvailability,
  listCategories,
  listLocations,
  listServiceAreas,
  listServices,
  updateAvailability,
  updateLocation,
  updateService,
  updateServiceArea,
};
