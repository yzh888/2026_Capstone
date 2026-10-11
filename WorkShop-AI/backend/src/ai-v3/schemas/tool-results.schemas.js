const { z } = require('zod');
const { taskStateSchema, taskFields, timestampSchema } = require('./task-state.schema');
const { evidenceSchema, intervalSchema } = require('./evidence.schema');
const uuid = z.string().uuid(), ids = z.array(uuid).max(100), str = z.string().max(6000);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const toolTtlMs = Object.freeze({
  get_service_categories: 86400000, resolve_location: 86400000,
  update_task_state: 300000, search_providers: 300000, get_provider_details: 300000,
  check_provider_availability: 60000,
});
const serviceSchema = z.object({
  service_id: uuid, provider_id: uuid, category_id: uuid, category_name: str, category_slug: str,
  title: str, description: str, skills: z.array(str).max(100),
  price_minor: z.string().regex(/^\d+$/).max(19), currency: z.string().regex(/^[A-Z]{3}$/),
  price_semantics: z.literal('reference'), updated_at: timestampSchema, evidence_ids: ids,
}).strict();
const providerShape = {
  provider_id: uuid, business_name: str, experience_years: z.number().int().min(0).max(100),
  verification_status: z.enum(['unverified', 'pending', 'verified']),
  rating_average: z.number().min(0).max(5), rating_count: z.number().int().nonnegative(),
};
const candidateSchema = z.object({
  ...providerShape, service: serviceSchema,
  service_area: z.object({
    area_id: uuid, location_id: uuid, country_code: z.string().regex(/^[A-Z]{2}$/), city: str,
    district: str.nullable(), distance_km: z.number().finite().nonnegative(), radius_km: z.number().positive(),
    coverage: z.literal(true), distance_basis: z.literal('service_area_centre'),
    location_precision: z.enum(['user_point', 'area_centre']),
  }).strict(), evidence_ids: ids,
}).strict();
const dataSchemas = Object.freeze({
  get_service_categories: z.object({
    categories: z.array(z.object({ id: uuid, parent_id: uuid.nullable(), name: str, slug: str,
      is_active: z.literal(true), evidence_ids: ids }).strict()).max(50),
    next_cursor: str.nullable(), has_more: z.boolean(),
  }).strict(),
  resolve_location: z.object({
    matches: z.array(z.object({ location_ref: z.string().min(1).max(160), location_id: uuid,
      country_code: z.string().regex(/^[A-Z]{2}$/), city: str, district: str.nullable(),
      latitude: z.number().min(-90).max(90).nullable(), longitude: z.number().min(-180).max(180).nullable(),
      precision: z.literal('area_centre'), evidence_ids: ids }).strict()).max(10), ambiguous: z.boolean(),
  }).strict(),
  update_task_state: z.object({ accepted: z.boolean(), revision: z.number().int().nonnegative(),
    task_state: taskStateSchema,
    field_status: z.array(z.object({ field: z.enum(taskFields), status: z.enum(['unknown', 'inferred', 'user_confirmed']) }).strict()).max(13),
    missing_fields: z.array(z.enum(taskFields)).max(13), invalid_fields: z.array(z.enum(taskFields)).max(13),
  }).strict(),
  search_providers: z.object({ candidates: z.array(candidateSchema).max(20),
    next_cursor: str.nullable(), has_more: z.boolean(), truncated: z.boolean(),
    query_context_hash: hash, coverage: z.literal('eligible_database_subset') }).strict(),
  get_provider_details: z.object({ providers: z.array(z.object({ ...providerShape, profile_description: str.nullable(),
    services: z.array(serviceSchema).max(10), evidence_ids: ids }).strict()).max(5),
    missing_provider_ids: z.array(uuid).max(5), missing_service_ids: z.array(uuid).max(10) }).strict(),
  check_provider_availability: z.object({ provider_id: uuid, service_id: uuid,
    starts_at: timestampSchema, ends_at: timestampSchema, timezone: z.string().min(1).max(64),
    published_intervals: z.array(intervalSchema).max(128), free_published_intervals: z.array(intervalSchema).max(384),
    published_overlap_minutes: z.number().int().nonnegative(), free_overlap_minutes: z.number().int().nonnegative(),
    status: z.enum(['published_overlap', 'no_overlap', 'unknown']), reservation_guaranteed: z.literal(false), evidence_ids: ids,
  }).strict(),
});
const envelopeSchema = z.object({
  tool_event_id: uuid, tool_name: z.enum(Object.keys(dataSchemas)), tool_version: z.literal('ai-v3-tools-v1'),
  status: z.enum(['ok', 'empty', 'error']), task_revision: z.number().int().nonnegative(),
  observed_at: timestampSchema, expires_at: timestampSchema, data: z.unknown(),
  evidence: z.array(evidenceSchema).max(500),
  error: z.object({ code: z.string().regex(/^[A-Z][A-Z0-9_]{0,79}$/), retryable: z.boolean(),
    invalid_fields: z.array(z.string().max(160)).max(20) }).strict().nullable(),
}).strict();
function validateToolResult(input) {
  const v = envelopeSchema.parse(input);
  const lifetime = Date.parse(v.expires_at) - Date.parse(v.observed_at);
  if (lifetime <= 0 || lifetime > toolTtlMs[v.tool_name]) throw new Error('Invalid observation lifetime for registered tool.');
  if (v.status === 'error') {
    if (v.data !== null || v.evidence.length || !v.error) throw new Error('Failure cannot contain facts.');
    return v;
  }
  if (v.error !== null) throw new Error('Successful result cannot have an error.');
  v.data = dataSchemas[v.tool_name].parse(v.data);
  const evidence = new Map(v.evidence.map(e => [e.id, e]));
  if (evidence.size !== v.evidence.length) throw new Error('Duplicate evidence IDs.');
  function check(value) {
    if (!value || typeof value !== 'object') return;
    if (value.evidence_ids) for (const id of value.evidence_ids) if (!evidence.has(id)) throw new Error('Unknown evidence reference.');
    Object.values(value).forEach(check);
  }
  check(v.data);
  if (v.tool_name === 'search_providers') {
    const pairs = v.data.candidates.map(c => c.provider_id + ':' + c.service.service_id);
    if (new Set(pairs).size !== pairs.length) throw new Error('Duplicate candidate pair.');
    for (const c of v.data.candidates) if (c.provider_id !== c.service.provider_id) throw new Error('Candidate relationship mismatch.');
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function fact(ids, path, value, provider, service, sourceId) {
    if (!ids.some(id => { const e = evidence.get(id);
      return e.fact_path === path && e.provider_id === provider && e.service_id === service
        && (sourceId === undefined || e.source_record_id === sourceId)
        && same(e.fact_value && typeof e.fact_value === 'object' && 'value' in e.fact_value ? e.fact_value.value : e.fact_value, value);
    })) throw new Error('Missing or mismatched field evidence: ' + path);
  }
  function provider(p, service = null) {
    for (const field of ['business_name', 'experience_years', 'verification_status', 'rating_average', 'rating_count',
      ...('profile_description' in p ? ['profile_description'] : [])]) {
      fact(p.evidence_ids, '/provider/' + field, p[field], p.provider_id, service, p.provider_id);
    }
  }
  function service(s) {
    for (const field of ['title', 'description', 'skills', 'category_id', 'price_minor', 'currency']) {
      fact(s.evidence_ids, '/service/' + field, s[field], s.provider_id, s.service_id, s.service_id);
    }
    for (const [field, value] of [['name', s.category_name], ['slug', s.category_slug], ['id', s.category_id]]) {
      fact(s.evidence_ids, '/category/' + field, value, s.provider_id, s.service_id, s.category_id);
    }
  }
  if (v.tool_name === 'get_service_categories') for (const c of v.data.categories) {
    for (const field of ['id', 'parent_id', 'name', 'slug', 'is_active']) fact(c.evidence_ids, '/category/' + field, c[field], null, null, c.id);
  }
  if (v.tool_name === 'resolve_location') for (const l of v.data.matches) {
    for (const field of ['id', 'country_code', 'city', 'district', 'latitude', 'longitude']) {
      fact(l.evidence_ids, '/location/' + field, field === 'id' ? l.location_id : l[field], null, null, l.location_id);
    }
  }
  if (v.tool_name === 'search_providers') for (const c of v.data.candidates) {
    provider(c, c.service.service_id); service(c.service);
    for (const field of ['distance_km', 'radius_km', 'coverage']) {
      fact(c.evidence_ids, '/coverage/' + field, c.service_area[field], c.provider_id, c.service.service_id, c.service_area.area_id);
    }
    for (const field of ['id', 'country_code', 'city', 'district']) {
      fact(c.evidence_ids, '/location/' + field, field === 'id' ? c.service_area.location_id : c.service_area[field],
        c.provider_id, c.service.service_id, c.service_area.location_id);
    }
    if (c.evidence_ids.some(id => evidence.get(id).source_table === 'locations' && evidence.get(id).source_updated_at === null)) throw new Error('Area label requires location version.');
    if (v.evidence.some(e => e.query_context_hash !== v.data.query_context_hash)) throw new Error('Query hash mismatch.');
  }
  if (v.tool_name === 'get_provider_details') for (const p of v.data.providers) {
    provider(p);
    for (const s of p.services) {
      if (s.provider_id !== p.provider_id) throw new Error('Service relationship mismatch.');
      service(s);
    }
  }
  if (v.tool_name === 'check_provider_availability') for (const field of ['published_overlap_minutes', 'free_overlap_minutes', 'status', 'reservation_guaranteed']) {
    fact(v.data.evidence_ids, '/availability/' + field, v.data[field], v.data.provider_id, v.data.service_id);
  }
  if (v.tool_name === 'check_provider_availability') for (const e of v.evidence) {
    if (e.fact_value && typeof e.fact_value === 'object' && 'formula_version' in e.fact_value
      && (e.fact_value.starts_at !== v.data.starts_at || e.fact_value.ends_at !== v.data.ends_at || e.fact_value.timezone !== v.data.timezone)) throw new Error('Availability provenance context mismatch.');
  }
  return v;
}
module.exports = { dataSchemas, serviceSchema, candidateSchema, validateToolResult, toolTtlMs };
