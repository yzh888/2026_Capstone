const { requireMembership, requireRetrievalState, requireTaskInterval } = require('../services/eligibility.service');
const { calculateAvailability } = require('../services/availability.service');
async function checkProviderAvailability(args, ctx) {
  requireTaskInterval(ctx.state, args);
  await requireRetrievalState(ctx.state, {}, ctx);
  requireMembership(ctx.ledger, args.provider_id, args.service_id);
  if (!(await ctx.eligibleDetails([args.provider_id], [args.service_id])).length) ctx.fail('CANDIDATE_UNAVAILABLE');
  const rows = await ctx.availability.schedules(args.provider_id, ctx.client);
  const busy = await ctx.availability.busy(args.provider_id, args.starts_at, args.ends_at, ctx.client);
  const result = calculateAvailability(rows, busy, args);
  const source = { provider: args.provider_id, service: args.service_id, table: 'availability', id: null, updated: null };
  const provenance = { formula_version: 'interval-union-v1', starts_at: args.starts_at, ends_at: args.ends_at,
    timezone: args.timezone, schedule_versions: rows.map(row => ({ id: row.id, updated_at: row.updated_at.toISOString() })),
    busy_intervals: result.busy_intervals, capacity_assumption: 'single_provider_capacity' };
  const evidence_ids = ['published_overlap_minutes', 'free_overlap_minutes'].map(field => ctx.fact('/availability/' + field,
    { value: result[field], ...provenance }, source, result.status === 'unknown' ? 'unknown' : 'derived'));
  evidence_ids.push(ctx.fact('/availability/status', result.status, source, result.status === 'unknown' ? 'unknown' : 'derived'),
    ctx.fact('/availability/reservation_guaranteed', false, source, 'derived'));
  const { busy_intervals, ...data } = result;
  return { data: { provider_id: args.provider_id, service_id: args.service_id, starts_at: args.starts_at, ends_at: args.ends_at,
    timezone: args.timezone, ...data, evidence_ids } };
}
module.exports = { checkProviderAvailability };
