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
    distanceKm: row.distance_km === null || row.distance_km === undefined ? null : Number(row.distance_km),
    matchedLocation: mapMatchedLocation(row),
    createdAt: row.created_at,
  };
}

const sortColumns = {
  newest: 's.created_at DESC',
  price_asc: 's.price_minor ASC',
  price_desc: 's.price_minor DESC',
  rating_desc: 'p.rating_average DESC',
  distance_asc: 'provider_distance.distance_km ASC',
};

async function search(filters, client) {
  const values = [];
  function param(value) {
    values.push(value);
    return `$${values.length}`;
  }

  const hasLocation = filters.lat !== undefined && filters.lng !== undefined;
  const conditions = [
    "s.status = 'active'",
    "p.verification_status NOT IN ('rejected', 'suspended')",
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
    let check = `
      EXISTS (
        SELECT 1 FROM availability a
        WHERE a.provider_id = p.id
          AND a.is_available = TRUE
          AND a.day_of_week = EXTRACT(DOW FROM ${day}::date)
          AND (a.valid_from IS NULL OR a.valid_from <= ${day}::date)
          AND (a.valid_until IS NULL OR a.valid_until >= ${day}::date)
    `;
    if (filters.availableTime) {
      check += ` AND ${param(filters.availableTime)}::time BETWEEN a.start_time AND a.end_time`;
    }
    conditions.push(check + ')');
  }

  // Distance needs a location to measure from, so this whole block is skipped when lat/lng aren't given.
  // The CTE finds, for each provider, their nearest service area that actually covers the search point
  // (distance <= that area's own radius_km) — plain spherical-law-of-cosines distance, no PostGIS needed.
  // DISTINCT ON keeps that single nearest row per provider, so the matched location travels with the
  // distance it produced and a provider with several covering areas still yields one row per service.
  let distanceCte = '';
  let distanceJoin = '';
  if (hasLocation) {
    const lat = param(filters.lat);
    const lng = param(filters.lng);
    distanceCte = `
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
              cos(radians(${lat})) * cos(radians(loc.latitude)) * cos(radians(loc.longitude) - radians(${lng}))
              + sin(radians(${lat})) * sin(radians(loc.latitude))
            ))) AS distance_km
          FROM provider_service_areas psa
          JOIN locations loc ON loc.id = psa.location_id
        ) AS areas
        WHERE distance_km <= radius_km
        ORDER BY provider_id, distance_km, location_id
      )
    `;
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
      p.business_name, p.rating_average, p.rating_count, p.verification_status,
      ${distanceColumns}
      COUNT(*) OVER()::INTEGER AS total_count
    FROM services s
    JOIN providers p ON p.id = s.provider_id
    JOIN categories c ON c.id = s.category_id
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

module.exports = { search };
