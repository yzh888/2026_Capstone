'use strict';

const { activeCategoryPathSql } = require('../utils/active-category-sql');
const { instantSchema } = require('./schemas');
const { querySchema, validateAcquisition, PricingSourceError, boundedCall } = require('./source-contract');

// One source statement on the caller's client/transaction. No connection, BEGIN,
// SET, write lock or isolation-level change. All area membership used by a retained
// service is captured, including public non-covering/missing-coordinate areas.
const PUBLIC_LISTING_SQL = `
WITH base AS (
  SELECT s.id AS service_id,s.provider_id,s.category_id,p.user_id AS provider_user_id,
    s.price_minor::text AS price_minor,s.currency,
    (s.status='active') AS service_active,(c.is_active AND ${activeCategoryPathSql('c')}) AS category_active,
    (u.account_status='active') AS account_active,
    EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id
      WHERE ur.user_id=u.id AND r.code='provider') AS has_provider_role,
    (p.operational_status='active') AS provider_operational,p.verification_status,
    to_char(s.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS service_updated_at,
    to_char(s.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS service_revision,
    to_char(c.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS category_revision,
    to_char(p.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS provider_revision,
    to_char(u.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS account_revision,
    geo.areas,geo.area_overflow
  FROM services s JOIN categories c ON c.id=s.category_id
  JOIN providers p ON p.id=s.provider_id JOIN users u ON u.id=p.user_id
  JOIN LATERAL (
    SELECT jsonb_agg(to_jsonb(area) ORDER BY area.id) AS areas,
      count(*) >= 257 AS area_overflow,bool_or(area.covered) AS covering
    FROM (
      SELECT psa.id,psa.location_id,psa.radius_km::text AS radius_km,
        loc.latitude::text AS latitude,loc.longitude::text AS longitude,
        loc.visibility,(loc.owner_user_id IS NULL) AS owner_is_null,
        to_char(psa.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
        to_char(loc.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS location_revision,
        CASE WHEN loc.latitude BETWEEN -90 AND 90 AND loc.longitude BETWEEN -180 AND 180
          AND psa.radius_km > 0 THEN
          6371.0088 * 2 * asin(sqrt(least(1.0,greatest(0.0,
            power(sin(radians(loc.latitude::float8-$3::float8)/2),2)
            +cos(radians($3::float8))*cos(radians(loc.latitude::float8))
            *power(sin(radians(loc.longitude::float8-$4::float8)/2),2))))) <= psa.radius_km
          ELSE false END AS covered
      FROM provider_service_areas psa JOIN locations loc ON loc.id=psa.location_id
      WHERE psa.provider_id=p.id AND loc.visibility='public' AND loc.owner_user_id IS NULL
      ORDER BY psa.id LIMIT 257
    ) area
  ) geo ON (geo.covering OR geo.area_overflow)
  WHERE s.status='active' AND c.is_active AND ${activeCategoryPathSql('c')} AND u.account_status='active'
    AND p.operational_status='active' AND p.verification_status NOT IN ('rejected','suspended')
    AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id
      WHERE ur.user_id=u.id AND r.code='provider')
    AND s.category_id=$1::uuid AND (NOT $2::boolean OR p.verification_status='verified')
  ORDER BY s.id LIMIT 257
)
SELECT * FROM base ORDER BY service_id`;

function createPricingRepository({ clock }) {
  if (typeof clock !== 'function') throw new TypeError('Trusted clock required.');
  return Object.freeze({
    sourceKind: 'marketplace_schema',
    async readCohort(request, client, runtime) {
      const { context } = querySchema.parse(request);
      if (context.environment !== 'production' || context.source_population !== 'marketplace_public_listings'
        || context.categories.length !== 1 || !context.geography?.point
        || !client || typeof client.query !== 'function') throw new PricingSourceError('PRICING_SOURCE_INVALID');
      instantSchema.parse(runtime.deadline_at);
      const values = [context.categories[0].id,context.verified_only,
        context.geography.point.latitude,context.geography.point.longitude];
      try {
        const result = await boundedCall(() => client.query({ text: PUBLIC_LISTING_SQL,values,
          query_timeout: Math.min(5000,Date.parse(runtime.deadline_at)-Date.parse(clock())),
          signal: runtime.signal }), { ...runtime, clock });
        if (!result || !Array.isArray(result.rows)) throw new PricingSourceError('PRICING_SOURCE_INVALID');
        const rows = validateAcquisition({ acquisition_version: 'pricing-source-read-v1',
          source_kind: 'marketplace_schema',rows: result.rows },context,'marketplace_schema');
        return { acquisition_version: 'pricing-source-read-v1',source_kind: 'marketplace_schema',rows };
      } catch (error) {
        if (error instanceof PricingSourceError) throw error;
        // No raw SQL, driver error, credentials or source payload escape this boundary.
        throw new PricingSourceError(['57014','QUERY_CANCELED'].includes(error?.code)
          ? 'PRICING_TIMEOUT' : 'PRICING_SOURCE_UNAVAILABLE');
      }
    },
  });
}
module.exports = { createPricingRepository, PUBLIC_LISTING_SQL };
