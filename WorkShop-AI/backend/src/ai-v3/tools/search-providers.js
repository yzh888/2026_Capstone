const { requireRetrievalState } = require('../services/eligibility.service');
function providerFacts(row, ctx, serviceId = null, description = false) {
  const fields = ['business_name', 'experience_years', 'verification_status', 'rating_average', 'rating_count'];
  if (description) fields.push('profile_description');
  return fields.map(field => ctx.fact('/provider/' + field, field === 'rating_average' ? Number(row[field]) : row[field],
    { provider: row.provider_id, service: serviceId, table: 'providers', id: row.provider_id, updated: row.provider_updated_at }));
}
function serviceFacts(row, ctx) {
  const ids = ['title', 'description', 'skills', 'category_id', 'price_minor', 'currency'].map(field =>
    ctx.fact('/service/' + field, row[field], { provider: row.provider_id, service: row.service_id, table: 'services', id: row.service_id, updated: row.service_updated_at }));
  for (const [field, value] of [['name', row.category_name], ['slug', row.category_slug], ['id', row.category_id]]) {
    ids.push(ctx.fact('/category/' + field, value, { provider: row.provider_id, service: row.service_id,
      table: 'categories', id: row.category_id, updated: row.category_updated_at }));
  }
  return { service_id: row.service_id, provider_id: row.provider_id, category_id: row.category_id,
    category_name: row.category_name, category_slug: row.category_slug, title: row.title, description: row.description,
    skills: row.skills, price_minor: row.price_minor, currency: row.currency, price_semantics: 'reference',
    updated_at: row.service_updated_at.toISOString(), evidence_ids: ids };
}
async function searchProviders(args, ctx) {
  await requireRetrievalState(ctx.state, args, ctx);
  const location = await ctx.locationService.resolveReference(ctx.state.location_ref, ctx.scope, ctx.catalog, ctx.client);
  const context = ctx.cursorContext(args), after = ctx.locationService.readCursor(args.cursor, context);
  if (after && after.length !== 2) ctx.fail('INVALID_REFERENCE');
  const observed = new Set(ctx.ledger.lifetimeCandidates), limit = args.limit;
  const pair = row => row.provider_id + ':' + row.service_id;
  const rows = await ctx.providers.search({ categories: args.category_ids, verified: ctx.state.verified_only,
    location, query: args.query_text, after, limit, observedOnly: observed.size === 60 ? [...observed] : null }, ctx.client);
  const candidates = []; let budgetBlocked = false;
  for (const row of rows.slice(0, limit)) {
    if (!observed.has(pair(row)) && observed.size === 60) { budgetBlocked = true; break; }
    const checkpoint = ctx.checkpoint();
    const provider = { provider_id: row.provider_id, business_name: row.business_name, experience_years: row.experience_years,
      verification_status: row.verification_status, rating_average: Number(row.rating_average), rating_count: row.rating_count };
    const evidenceIds = providerFacts(row, ctx, row.service_id);
    const source = { provider: row.provider_id, service: row.service_id, table: 'provider_service_areas', id: row.area_id, updated: null };
    evidenceIds.push(ctx.fact('/coverage/distance_km', { value: row.distance_km, formula_version: 'haversine-v1', location_ref: location.ref,
      requested_location: { location_id: location.source_id, latitude: location.latitude, longitude: location.longitude, source_updated_at: location.source_updated_at },
      area: { area_id: row.area_id, radius_km: row.radius_km, centre: { location_id: row.location_id,
        latitude: row.area_latitude, longitude: row.area_longitude, source_updated_at: row.area_location_updated_at.toISOString() } } }, source, 'derived'));
    evidenceIds.push(ctx.fact('/coverage/radius_km', row.radius_km, source), ctx.fact('/coverage/coverage', true, source, 'derived'));
    for (const field of ['id', 'country_code', 'city', 'district']) {
      evidenceIds.push(ctx.fact('/location/' + field, field === 'id' ? row.location_id : row[field], {
        provider: row.provider_id, service: row.service_id, table: 'locations', id: row.location_id, updated: row.area_location_updated_at,
      }));
    }
    const candidate = { ...provider, service: serviceFacts(row, ctx), service_area: { area_id: row.area_id, location_id: row.location_id,
      country_code: row.country_code, city: row.city, district: row.district, distance_km: row.distance_km, radius_km: row.radius_km,
      coverage: true, distance_basis: 'service_area_centre', location_precision: location.precision }, evidence_ids: evidenceIds };
    if (!ctx.fits({ candidates: [...candidates, candidate] })) {
      ctx.restore(checkpoint);
      if (!candidates.length) ctx.fail('FACT_LIMIT_EXCEEDED');
      break;
    }
    candidates.push(candidate);
    observed.add(pair(row));
  }
  const more = !budgetBlocked && rows.length > candidates.length
    && (observed.size < 60 || observed.has(pair(rows[candidates.length])));
  const truncated = budgetBlocked || observed.size === 60;
  return { data: { candidates, has_more: more, truncated,
    next_cursor: more ? ctx.locationService.issueCursor([candidates.at(-1).provider_id, candidates.at(-1).service.service_id], context) : null,
    query_context_hash: ctx.queryHash, coverage: 'eligible_database_subset' }, empty: !candidates.length };
}
module.exports = { searchProviders, serviceFacts, providerFacts };
