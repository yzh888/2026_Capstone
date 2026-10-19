const { getPool } = require('../config/database');

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function mapMatchedLocation(row) {
  if (!row.location_id) return null;

  return {
    locationId: row.location_id,
    countryCode: row.country_code,
    city: row.city,
    district: row.district,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
  };
}

function mapSearchResult(row) {
  return {
    serviceId: row.id,
    title: row.title,
    description: row.description,
    priceMinor: Number(row.price_minor),
    currency: row.currency,
    categoryId: row.category_id,
    categoryName: row.category_name,
    providerId: row.provider_id,
    businessName: row.business_name,
    ratingAverage: Number(row.rating_average),
    ratingCount: row.rating_count,
    verificationStatus: row.verification_status,
    distanceKm: row.distance_km === null || row.distance_km === undefined
      ? null
      : Number(row.distance_km),
    matchedLocation: mapMatchedLocation(row),
    createdAt: row.created_at,
  };
}

// Shared by search() and findAlternativeProviders(). For every provider it keeps
// the single nearest service area that actually covers the given point
// (distance <= that area's own radius_km) - plain spherical law of cosines, no
// PostGIS needed. DISTINCT ON keeps that one nearest row per provider, so the
// matched location always travels with the distance it produced.
function distanceCteSql(latParam, lngParam) {
  return `
      WITH provider_distance AS (
        SELECT DISTINCT ON (provider_id)
          provider_id,
          distance_km,
          location_id,
          country_code,
          city,
          district,
          latitude,
          longitude
        FROM (
          SELECT
            psa.provider_id,
            psa.radius_km,
            loc.id AS location_id,
            loc.country_code,
            loc.city,
            loc.district,
            loc.latitude,
            loc.longitude,
            6371 * acos(LEAST(1, GREATEST(-1,
              cos(radians(${latParam})) * cos(radians(loc.latitude)) * cos(radians(loc.longitude) - radians(${lngParam}))
              + sin(radians(${latParam})) * sin(radians(loc.latitude))
            ))) AS distance_km
          FROM provider_service_areas psa
          JOIN locations loc ON loc.id = psa.location_id
        ) AS areas
        WHERE distance_km <= radius_km
        ORDER BY provider_id, distance_km, location_id
      )
    `;
}

// Also shared: the provider must have an availability row for that weekday that
// is still valid on that date, and that covers the time of day when one is given.
function availabilityExistsSql(dayParam, timeParam) {
  let check = `
      EXISTS (
        SELECT 1 FROM availability a
        WHERE a.provider_id = p.id
          AND a.is_available = TRUE
          AND a.day_of_week = EXTRACT(DOW FROM ${dayParam}::date)
          AND (a.valid_from IS NULL OR a.valid_from <= ${dayParam}::date)
          AND (a.valid_until IS NULL OR a.valid_until >= ${dayParam}::date)
    `;

  if (timeParam) {
    check += ` AND ${timeParam}::time BETWEEN a.start_time AND a.end_time`;
  }

  return check + ')';
}

const sortColumns = {
  newest: 's.created_at DESC',
  price_asc: 's.price_minor ASC',
  price_desc: 's.price_minor DESC',
  rating_desc: 'p.rating_average DESC',
  distance_asc: 'provider_distance.distance_km ASC',
};

// The latest approved snapshot is the public business identity while a verified provider edits current details or waits for another review.
const approvedSnapshotJoin = `
  LEFT JOIN LATERAL (
    SELECT
      snapshot.submission_id,
      snapshot.business_name
    FROM provider_verification_submissions submission
    JOIN provider_verification_snapshots snapshot
      ON snapshot.submission_id = submission.id
    WHERE submission.provider_id = p.id
      AND submission.status = 'verified'
    ORDER BY submission.submitted_at DESC, submission.id DESC
    LIMIT 1
  ) approved ON TRUE
`;

const publicBusinessNameColumn = `
  CASE
    WHEN approved.submission_id IS NOT NULL
      THEN approved.business_name
    ELSE p.business_name
  END AS business_name
`;

const publicProviderEligibilitySql = `
  p.operational_status = 'active'
  AND EXISTS (
    SELECT 1
    FROM users u
    WHERE u.id = p.user_id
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

const activeCategoryPathSql = `
  NOT EXISTS (
    WITH RECURSIVE category_path AS (
      SELECT root.id, root.parent_id, root.is_active
      FROM categories root
      WHERE root.id = c.id
      UNION
      SELECT parent.id, parent.parent_id, parent.is_active
      FROM categories parent
      JOIN category_path child ON child.parent_id = parent.id
    )
    SELECT 1 FROM category_path WHERE is_active = FALSE
  )
`;

async function search(filters, client) {
  const values = [];
  function param(value) {
    values.push(value);
    return `$${values.length}`;
  }

  const hasLocation = filters.lat !== undefined && filters.lng !== undefined;
  const conditions = [
    "s.status = 'active'",
    activeCategoryPathSql,
    "p.verification_status NOT IN ('rejected', 'suspended')",
    publicProviderEligibilitySql,
  ];

  if (filters.categoryId) conditions.push(`s.category_id = ${param(filters.categoryId)}`);
  if (filters.categorySlug) conditions.push(`c.slug = ${param(filters.categorySlug)}`);
  if (filters.minPrice !== undefined) conditions.push(`s.price_minor >= ${param(filters.minPrice)}`);
  if (filters.maxPrice !== undefined) conditions.push(`s.price_minor <= ${param(filters.maxPrice)}`);
  if (filters.minRating !== undefined) conditions.push(`p.rating_average >= ${param(filters.minRating)}`);
  if (filters.verificationStatus) conditions.push(`p.verification_status = ${param(filters.verificationStatus)}`);

  if (filters.q) {
    const keyword = param(`%${escapeLikePattern(filters.q)}%`);
    conditions.push(`(s.title ILIKE ${keyword} OR s.description ILIKE ${keyword} OR c.name ILIKE ${keyword})`);
  }

  if (filters.availableOn) {
    const day = param(filters.availableOn);
    const time = filters.availableTime ? param(filters.availableTime) : null;
    conditions.push(availabilityExistsSql(day, time));
  }

  // Distance needs a location to measure from, so this whole block is skipped when lat/lng aren't given.
  // A provider with several covering areas still yields one row per service, reporting the nearest area.
  let distanceCte = '';
  let distanceJoin = '';
  if (hasLocation) {
    const lat = param(filters.lat);
    const lng = param(filters.lng);
    distanceCte = distanceCteSql(lat, lng);
    distanceJoin = 'JOIN provider_distance ON provider_distance.provider_id = p.id';
    if (filters.radiusKm !== undefined) {
      conditions.push(`provider_distance.distance_km <= ${param(filters.radiusKm)}`);
    }
  }

  const distanceColumns = hasLocation
    ? `provider_distance.distance_km,
      provider_distance.location_id,
      provider_distance.country_code,
      provider_distance.city,
      provider_distance.district,
      provider_distance.latitude,
      provider_distance.longitude,`
    : 'NULL::numeric AS distance_km,';

  const orderBy = sortColumns[filters.sort] || sortColumns.newest;
  const limit = param(filters.limit);
  const offset = param((filters.page - 1) * filters.limit);

  const sql = `
    ${distanceCte}
    SELECT
      s.*, c.name AS category_name,
      ${publicBusinessNameColumn},
      p.rating_average, p.rating_count, p.verification_status,
      ${distanceColumns}
      COUNT(*) OVER()::INTEGER AS total_count
    FROM services s
    JOIN providers p ON p.id = s.provider_id
    JOIN categories c ON c.id = s.category_id
    ${approvedSnapshotJoin}
    ${distanceJoin}
    WHERE ${conditions.join(' AND ')}
    ORDER BY ${orderBy}
    LIMIT ${limit} OFFSET ${offset}
  `;

  const result = await (client || getPool()).query(sql, values);
  return {
    items: result.rows.map(mapSearchResult),
    total: result.rows[0]?.total_count || 0,
  };
}

// Week 7 alternative providers, for the card list under a provider's details.
//
// A separate query from search() on purpose. It has to return one row per
// PROVIDER (search returns one row per service), it has to drop the provider the
// customer is already looking at, and both of those must happen before the top
// three are picked. DISTINCT ON insists on its own column first in ORDER BY, so
// the de-duplication runs in an inner query and the real ordering in the outer
// one.
//
// When a provider has several matching services, the card shows the most
// recently listed one - the same 'newest' idea search() already uses, and not a
// price comparison. The service id is the final tie-breaker, so the order never
// changes between two runs over the same data.
//
// Ties are broken with plain columns, in order, not with a combined score:
// two providers the same distance away are separated by their rating, and two
// equal ratings by how many reviews that average is based on. Nothing here is
// weighted, and price is never part of the ordering. These lists are used only
// by findAlternativeProviders; search() keeps its own sortColumns above.
const alternativeSortColumns = {
  distance_asc: {
    inner: 'provider_distance.distance_km ASC, p.rating_average DESC, p.rating_count DESC',
    outer: 'distance_km ASC, rating_average DESC, rating_count DESC',
  },
  rating_desc: {
    inner: 'p.rating_average DESC, p.rating_count DESC',
    outer: 'rating_average DESC, rating_count DESC',
  },
};

async function findAlternativeProviders(filters, client) {
  const values = [];
  function param(value) {
    values.push(value);
    return `$${values.length}`;
  }

  const hasLocation = filters.lat !== undefined && filters.lng !== undefined;
  const conditions = [
    "s.status = 'active'",
    activeCategoryPathSql,
    "p.verification_status NOT IN ('rejected', 'suspended')",
    publicProviderEligibilitySql,
    `p.id <> ${param(filters.excludeProviderId)}`,
  ];

  if (filters.categoryId) conditions.push(`s.category_id = ${param(filters.categoryId)}`);
  if (filters.categorySlug) conditions.push(`c.slug = ${param(filters.categorySlug)}`);

  if (filters.availableOn) {
    const day = param(filters.availableOn);
    const time = filters.availableTime ? param(filters.availableTime) : null;
    conditions.push(availabilityExistsSql(day, time));
  }

  let distanceCte = '';
  let distanceJoin = '';
  if (hasLocation) {
    const lat = param(filters.lat);
    const lng = param(filters.lng);
    distanceCte = distanceCteSql(lat, lng);
    distanceJoin = 'JOIN provider_distance ON provider_distance.provider_id = p.id';
    if (filters.radiusKm !== undefined) {
      conditions.push(`provider_distance.distance_km <= ${param(filters.radiusKm)}`);
    }
  }

  const distanceColumns = hasLocation
    ? `provider_distance.distance_km,
      provider_distance.location_id,
      provider_distance.country_code,
      provider_distance.city,
      provider_distance.district,
      provider_distance.latitude,
      provider_distance.longitude,`
    : 'NULL::numeric AS distance_km,';

  const sort = alternativeSortColumns[filters.sort] || alternativeSortColumns.rating_desc;
  const limit = param(filters.limit);

  const sql = `
    ${distanceCte}
    SELECT * FROM (
      SELECT DISTINCT ON (p.id)
        s.*, c.name AS category_name,
        ${publicBusinessNameColumn},
        p.rating_average, p.rating_count, p.verification_status,
        ${distanceColumns}
        s.id AS tie_break_id
      FROM services s
      JOIN providers p ON p.id = s.provider_id
      JOIN categories c ON c.id = s.category_id
      ${approvedSnapshotJoin}
      ${distanceJoin}
      WHERE ${conditions.join(' AND ')}
      ORDER BY p.id, ${sort.inner}, s.created_at DESC, s.id
    ) AS one_service_per_provider
    ORDER BY ${sort.outer}, tie_break_id
    LIMIT ${limit}
  `;

  const result = await (client || getPool()).query(sql, values);
  return result.rows.map(mapSearchResult);
}

module.exports = { findAlternativeProviders, search };
