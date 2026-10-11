const { requireMembership, requireRetrievalState } = require('../services/eligibility.service');
const { serviceFacts, providerFacts } = require('./search-providers');
async function getProviderDetails(args, ctx) {
  await requireRetrievalState(ctx.state, {}, ctx);
  const selectedIds = args.service_ids.length ? args.service_ids : [...ctx.ledger.candidates.values()]
    .filter(c => args.provider_ids.includes(c.provider_id)).map(c => c.service.service_id);
  if (selectedIds.length > 10) ctx.fail('FACT_LIMIT_EXCEEDED');
  for (const provider of args.provider_ids) {
    if (![...ctx.ledger.candidates.values()].some(c => c.provider_id === provider)) ctx.fail('CANDIDATE_REQUIRED');
  }
  for (const service of selectedIds) {
    const c = [...ctx.ledger.candidates.values()].find(c => c.service.service_id === service && args.provider_ids.includes(c.provider_id));
    if (!c) ctx.fail('CANDIDATE_REQUIRED');
    requireMembership(ctx.ledger, c.provider_id, service);
  }
  const rows = await ctx.eligibleDetails(args.provider_ids, selectedIds);
  const providers = [];
  for (const row of rows) {
    let provider = providers.find(p => p.provider_id === row.provider_id);
    if (!provider) {
      provider = { provider_id: row.provider_id, business_name: row.business_name, profile_description: row.profile_description,
        experience_years: row.experience_years, verification_status: row.verification_status,
        rating_average: Number(row.rating_average), rating_count: row.rating_count, services: [],
        evidence_ids: providerFacts(row, ctx, null, true) };
      providers.push(provider);
    }
    provider.services.push(serviceFacts(row, ctx));
  }
  return { data: { providers, missing_provider_ids: args.provider_ids.filter(id => !providers.some(p => p.provider_id === id)),
    missing_service_ids: selectedIds.filter(id => !rows.some(row => row.service_id === id)) }, empty: !providers.length };
}
module.exports = { getProviderDetails };
