const { z } = require('zod');
const { timestampSchema, timezoneSchema } = require('./task-state.schema');
const uuid = z.string().uuid();
const timestamp = timestampSchema.nullable();
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const interval = z.object({ start_at: timestampSchema, end_at: timestampSchema }).strict()
  .refine(v => Date.parse(v.end_at) > Date.parse(v.start_at), 'Positive half-open interval required.');
const coordinate = z.object({
  location_id: uuid.nullable(), latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180), source_updated_at: timestamp,
}).strict();
const distanceFact = z.object({
  value: z.number().finite().nonnegative(), formula_version: z.literal('haversine-v1'),
  location_ref: z.string().max(160), requested_location: coordinate,
  area: z.object({ area_id: uuid, radius_km: z.number().positive(), centre: coordinate }).strict(),
}).strict();
const overlapFact = z.object({
  value: z.number().int().nonnegative(), formula_version: z.literal('interval-union-v1'),
  starts_at: timestampSchema, ends_at: timestampSchema, timezone: timezoneSchema,
  schedule_versions: z.array(z.object({ id: uuid, updated_at: timestampSchema }).strict()).max(64),
  busy_intervals: z.array(interval).max(256), capacity_assumption: z.literal('single_provider_capacity'),
}).strict();
const string = z.string().max(6000);
const values = {
  '/category/id': uuid, '/category/parent_id': uuid.nullable(), '/category/name': string,
  '/category/slug': string, '/category/is_active': z.literal(true),
  '/location/id': uuid, '/location/country_code': z.string().regex(/^[A-Z]{2}$/),
  '/location/city': string, '/location/district': string.nullable(),
  '/location/latitude': z.number().min(-90).max(90).nullable(),
  '/location/longitude': z.number().min(-180).max(180).nullable(),
  '/provider/business_name': string, '/provider/profile_description': string.nullable(),
  '/provider/experience_years': z.number().int().min(0).max(100),
  '/provider/verification_status': z.enum(['unverified', 'pending', 'verified']),
  '/provider/rating_average': z.number().min(0).max(5), '/provider/rating_count': z.number().int().nonnegative(),
  '/service/title': string, '/service/description': string, '/service/skills': z.array(string).max(100),
  '/service/category_id': uuid, '/service/price_minor': z.string().regex(/^\d+$/).max(19),
  '/service/currency': z.string().regex(/^[A-Z]{3}$/),
  '/coverage/distance_km': distanceFact, '/coverage/radius_km': z.number().positive(),
  '/coverage/coverage': z.boolean(),
  '/availability/published_overlap_minutes': overlapFact, '/availability/free_overlap_minutes': overlapFact,
  '/availability/status': z.enum(['published_overlap', 'no_overlap', 'unknown']),
  '/availability/reservation_guaranteed': z.literal(false),
};
const evidenceSchema = z.object({
  id: uuid, provider_id: uuid.nullable(), service_id: uuid.nullable(),
  source_table: z.enum(['categories', 'locations', 'providers', 'services', 'provider_service_areas', 'availability']),
  source_record_id: uuid.nullable(), source_updated_at: timestamp,
  fact_path: z.enum(Object.keys(values)), fact_value: z.unknown(),
  epistemic_status: z.enum(['database_record', 'provider_reported', 'customer_reported', 'derived', 'unknown']),
  query_context_hash: hash,
}).strict().superRefine((v, ctx) => {
  if (!values[v.fact_path].safeParse(v.fact_value).success) {
    ctx.addIssue({ code: 'custom', path: ['fact_value'], message: 'Invalid value for factual path.' });
  }
  const table = v.fact_path.startsWith('/category/') ? 'categories'
    : v.fact_path.startsWith('/location/') ? 'locations'
      : v.fact_path.startsWith('/provider/') ? 'providers'
        : v.fact_path.startsWith('/service/') ? 'services'
          : v.fact_path.startsWith('/coverage/') ? 'provider_service_areas' : 'availability';
  if (table !== v.source_table) ctx.addIssue({ code: 'custom', message: 'Fact/source mismatch.' });
  if (['providers', 'services', 'provider_service_areas', 'availability'].includes(table) && !v.provider_id) {
    ctx.addIssue({ code: 'custom', message: 'Provider fact requires provider identity.' });
  }
  if (['services', 'provider_service_areas', 'availability'].includes(table) && !v.service_id) {
    ctx.addIssue({ code: 'custom', message: 'Service-scoped fact requires service identity.' });
  }
  if (table === 'providers' && v.source_record_id !== v.provider_id) ctx.addIssue({ code: 'custom', message: 'Provider source mismatch.' });
  if (table === 'services' && v.source_record_id !== v.service_id) ctx.addIssue({ code: 'custom', message: 'Service source mismatch.' });
  if (v.fact_path === '/coverage/distance_km' && values[v.fact_path].safeParse(v.fact_value).success
    && (v.fact_value.area.area_id !== v.source_record_id || v.epistemic_status !== 'derived')) {
    ctx.addIssue({ code: 'custom', message: 'Derived area provenance mismatch.' });
  }
  if (['/category/id', '/location/id'].includes(v.fact_path) && v.source_record_id !== v.fact_value) {
    ctx.addIssue({ code: 'custom', message: 'Catalogue source identity mismatch.' });
  }
});
module.exports = { evidenceSchema, factValueSchemas: Object.freeze(values), intervalSchema: interval };
