const { getPool } = require('../config/database');
const { FIELDS, decryptField, encryptField } = require('../utils/field-encryption');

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
    adminRemovedAt: row.admin_removed_at ?? null,
    adminRemovalReason: row.admin_removal_reason ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAdminService(row) {
  if (!row) return null;
  return {
    ...mapService(row),
    provider: {
      businessName: row.provider_business_name,
      ownerDisplayName: row.owner_display_name,
    },
  };
}

// Private customer addresses are stored encrypted and bound to their owner.
// Public shared locations keep plain text.
function locationAddress(row) {
  if (row.visibility === 'private' && row.owner_user_id) {
    return decryptField(row.address, FIELDS.PRIVATE_LOCATION_ADDRESS, row.owner_user_id);
  }
  return row.address;
}

function mapLocation(row) {
  if (!row) return null;
  return {
    id: row.id,
    countryCode: row.country_code,
    city: row.city,
    district: row.district,
    address: locationAddress(row),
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

function categoryPathActiveSql(categoryIdSql) {
  return `
    NOT EXISTS (
      WITH RECURSIVE category_path AS (
        SELECT root.id, root.parent_id, root.is_active
        FROM categories root
        WHERE root.id = ${categoryIdSql}
        UNION
        SELECT parent.id, parent.parent_id, parent.is_active
        FROM categories parent
        JOIN category_path child ON child.parent_id = parent.id
      )
      SELECT 1 FROM category_path WHERE is_active = FALSE
    )
  `;
}

async function listCategories({ page, limit, active }, client) {
  const conditions = [];
  const values = [];
  if (active !== undefined) {
    values.push(active);
    conditions.push(`is_active = $${values.length}`);
    if (active) conditions.push(categoryPathActiveSql('categories.id'));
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

async function listAvailableCategoryTerms(client) {
  const result = await queryable(client).query(
    `SELECT c.name, c.slug
     FROM categories c
     WHERE c.is_active = TRUE
       AND ${categoryPathActiveSql('c.id')}
     ORDER BY c.name ASC, c.id ASC`,
  );
  return result.rows.map((row) => ({ name: row.name, slug: row.slug }));
}

async function findCategoryById(id, client) {
  const result = await queryable(client).query('SELECT * FROM categories WHERE id = $1', [id]);
  return mapCategory(result.rows[0]);
}

async function findAvailableCategoryById(id, client) {
  const result = await queryable(client).query(
    `SELECT * FROM categories
     WHERE id = $1 AND ${categoryPathActiveSql('categories.id')}`,
    [id],
  );
  return mapCategory(result.rows[0]);
}

async function lockCategoryById(client, id) {
  const result = await client.query(
    'SELECT * FROM categories WHERE id = $1 FOR UPDATE',
    [id],
  );
  return mapCategory(result.rows[0]);
}

async function listAdminCategories({ page, limit, active, q }, client) {
  const conditions = [];
  const values = [];
  if (active !== undefined) {
    values.push(active);
    conditions.push(`is_active = $${values.length}`);
  }
  if (q) {
    values.push(q.trim().toLowerCase());
    conditions.push(
      `(POSITION($${values.length} IN LOWER(name)) > 0
        OR POSITION($${values.length} IN LOWER(slug)) > 0)`,
    );
  }
  const whereClause = conditions.length
    ? `WHERE ${conditions.join(' AND ')}`
    : '';
  const database = queryable(client);
  const count = await database.query(
    `SELECT COUNT(*)::INTEGER AS total FROM categories ${whereClause}`,
    values,
  );
  const listValues = [...values, limit, (page - 1) * limit];
  const result = await database.query(
    `
      SELECT *
      FROM categories
      ${whereClause}
      ORDER BY name ASC, id ASC
      LIMIT $${listValues.length - 1}
      OFFSET $${listValues.length}
    `,
    listValues,
  );
  return {
    items: result.rows.map(mapCategory),
    total: count.rows[0].total,
  };
}

async function createCategory(client, category) {
  const result = await client.query(
    `
      INSERT INTO categories (parent_id, name, slug, is_active)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `,
    [
      category.parentId ?? null,
      category.name,
      category.slug,
      category.isActive ?? true,
    ],
  );
  return mapCategory(result.rows[0]);
}

async function updateCategory(id, changes, client) {
  const columns = {
    parentId: 'parent_id',
    name: 'name',
    isActive: 'is_active',
  };
  const entries = Object.entries(columns)
    .filter(([field]) => changes[field] !== undefined);
  if (entries.length === 0) return findCategoryById(id, client);

  const assignments = entries.map(
    ([field, column], index) => `${column} = $${index + 2}`,
  );
  const result = await queryable(client).query(
    `UPDATE categories
     SET ${assignments.join(', ')}
     WHERE id = $1
     RETURNING *`,
    [id, ...entries.map(([field]) => changes[field])],
  );
  return mapCategory(result.rows[0]);
}

async function wouldCreateCategoryCycle(categoryId, proposedParentId, client) {
  const result = await queryable(client).query(
    `
      WITH RECURSIVE ancestors AS (
        SELECT id, parent_id FROM categories WHERE id = $2
        UNION
        SELECT c.id, c.parent_id
        FROM categories c
        JOIN ancestors a ON c.id = a.parent_id
      )
      SELECT EXISTS (
        SELECT 1 FROM ancestors WHERE id = $1
      ) AS would_cycle
    `,
    [categoryId, proposedParentId],
  );
  return result.rows[0].would_cycle;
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

const publicServiceCategoryEligibility = categoryPathActiveSql('s.category_id');

const publicServiceEligibilitySql = `
  s.status = 'active'
  AND s.admin_removed_at IS NULL
  AND ${publicServiceProviderEligibility}
  AND ${publicServiceCategoryEligibility}
`;

async function findServiceById(id, client) {
  const result = await queryable(client).query(
    'SELECT * FROM services WHERE id = $1',
    [id],
  );
  return mapService(result.rows[0]);
}

async function lockServiceById(client, id) {
  const result = await queryable(client).query(
    'SELECT * FROM services WHERE id = $1 FOR UPDATE',
    [id],
  );
  return mapService(result.rows[0]);
}

async function findAdminServiceById(id, client) {
  const result = await queryable(client).query(
    `
      SELECT s.*, p.business_name AS provider_business_name,
             u.display_name AS owner_display_name
      FROM services s
      JOIN providers p ON p.id = s.provider_id
      JOIN users u ON u.id = p.user_id
      WHERE s.id = $1
    `,
    [id],
  );
  return mapAdminService(result.rows[0]);
}

async function findPublicServiceById(id, client) {
  const result = await queryable(client).query(
    `
      SELECT s.*
      FROM services s
      WHERE s.id = $1
        AND ${publicServiceEligibilitySql}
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
    conditions.push(publicServiceEligibilitySql);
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

async function listAdminServices({ page, limit, providerId, status, q }, client) {
  const conditions = [];
  const values = [];

  if (providerId) {
    values.push(providerId);
    conditions.push(`s.provider_id = $${values.length}`);
  }
  if (status) {
    values.push(status);
    conditions.push(`s.status = $${values.length}`);
  }
  if (q) {
    values.push(q.trim().toLowerCase());
    const position = values.length;
    conditions.push(`(
      POSITION($${position} IN LOWER(s.title)) > 0
      OR POSITION($${position} IN LOWER(p.business_name)) > 0
      OR POSITION($${position} IN LOWER(u.display_name)) > 0
    )`);
  }

  const whereClause = conditions.length
    ? `WHERE ${conditions.join(' AND ')}`
    : '';
  const database = queryable(client);
  const countResult = await database.query(
    `
      SELECT COUNT(*)::INTEGER AS total
      FROM services s
      JOIN providers p ON p.id = s.provider_id
      JOIN users u ON u.id = p.user_id
      ${whereClause}
    `,
    values,
  );

  const listValues = [...values, limit, (page - 1) * limit];
  const result = await database.query(
    `
      SELECT s.*, p.business_name AS provider_business_name,
             u.display_name AS owner_display_name
      FROM services s
      JOIN providers p ON p.id = s.provider_id
      JOIN users u ON u.id = p.user_id
      ${whereClause}
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT $${listValues.length - 1}
      OFFSET $${listValues.length}
    `,
    listValues,
  );

  return {
    items: result.rows.map(mapAdminService),
    total: countResult.rows[0].total,
  };
}

async function removeServiceByAdmin(id, reason, client) {
  const result = await queryable(client).query(
    `
      UPDATE services
      SET status = 'inactive',
          admin_removed_at = now(),
          admin_removal_reason = $2
      WHERE id = $1 AND admin_removed_at IS NULL
      RETURNING *
    `,
    [id, reason],
  );
  return mapService(result.rows[0]);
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
  const removalGuard = changes.status !== undefined && changes.status !== 'inactive'
    ? ' AND admin_removed_at IS NULL'
    : '';
  const result = await queryable(client).query(
    `UPDATE services SET ${assignments.join(', ')} WHERE id = $1${removalGuard} RETURNING *`,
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
        encryptField(location.address ?? null, FIELDS.PRIVATE_LOCATION_ADDRESS, ownerUserId),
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

// Public service-area geography from a verified Geoapify selection. The public
// partial unique index on (geocoding_provider, external_place_id) makes repeat
// selections reuse one row. Private customer rows live under a different
// partial index, so a conflict here can never match or expose them. No
// address text is stored for these rows.
async function createOrFindPublicGeocodedLocation(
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
        VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, 'public', NULL)
        ON CONFLICT (
          geocoding_provider,
          external_place_id
        )
        WHERE visibility = 'public'
          AND external_place_id IS NOT NULL
        DO NOTHING
        RETURNING *
      `,
      [
        location.countryCode,
        location.city,
        location.district ?? null,
        location.latitude,
        location.longitude,
        location.geocodingProvider,
        location.externalPlaceId,
      ],
    );

  if (insertion.rows[0]) {
    return {
      location: mapLocation(insertion.rows[0]),
      created: true,
    };
  }

  const existing =
    await database.query(
      `
        SELECT *
        FROM locations
        WHERE geocoding_provider = $1
          AND external_place_id = $2
          AND visibility = 'public'
          AND owner_user_id IS NULL
        LIMIT 1
        FOR SHARE
      `,
      [
        location.geocodingProvider,
        location.externalPlaceId,
      ],
    );

  return {
    location: mapLocation(existing.rows[0]),
    created: false,
  };
}

// Locks a public location inside the caller's transaction. 'share' keeps its
// coordinates stable while a service area is attached; 'update' is used by
// the admin location edit.
async function lockPublicLocationById(client, id, mode = 'share') {
  const lockClause = mode === 'update' ? 'FOR UPDATE' : 'FOR SHARE';
  const result = await client.query(
    `
      SELECT *
      FROM locations
      WHERE id = $1
        AND visibility = 'public'
        AND owner_user_id IS NULL
      ${lockClause}
    `,
    [id],
  );

  return mapLocation(result.rows[0]);
}

async function isLocationUsedByServiceArea(id, client) {
  const result = await queryable(client).query(
    `
      SELECT EXISTS (
        SELECT 1
        FROM provider_service_areas
        WHERE location_id = $1
      ) AS in_use
    `,
    [id],
  );

  return result.rows[0].in_use === true;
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
  createCategory,
  createLocation,
  createOrFindPrivateLocation,
  createOrFindPublicGeocodedLocation,
  createService,
  createServiceArea,
  deleteAvailability,
  deleteServiceArea,
  findAvailabilityById,
  findAdminServiceById,
  findAvailableCategoryById,
  findCategoryById,
  findLocationById,
  findLocationsByIds,
  findLocationForUser,
  findPublicLocationById,
  findServiceAreaById,
  findPublicServiceById,
  findServiceById,
  isLocationUsedByServiceArea,
  listAvailability,
  listAdminServices,
  listAdminCategories,
  listAvailableCategoryTerms,
  listCategories,
  listLocations,
  listServiceAreas,
  listServices,
  lockCategoryById,
  lockPublicLocationById,
  lockServiceById,
  publicServiceEligibilitySql,
  removeServiceByAdmin,
  updateAvailability,
  updateCategory,
  updateLocation,
  updateService,
  updateServiceArea,
  wouldCreateCategoryCycle,
};
