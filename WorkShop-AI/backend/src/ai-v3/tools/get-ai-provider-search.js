const { searchProviders } = require('./search-providers');
const AI_PROVIDER_PAGE_LIMIT = 1, AI_PROVIDER_MAX_PAGES = 20;
// A selected search action traverses stable database IDs, never ranks candidates.
// Per-action result bounds (20 pairs, 500 facts, bytes) and lifetime 60 remain.
async function getAiProviderSearch(args, ctx) {
  const candidates = [], lifetimeCandidates = new Set(ctx.ledger.lifetimeCandidates);
  let cursor = null, hasMore = false, truncated = false;
  for (let page = 0; page < AI_PROVIDER_MAX_PAGES; page++) {
    ctx.checkDeadline();
    const checkpoint = ctx.checkpoint();
    const output = await searchProviders({ ...args, cursor }, { ...ctx,
      ledger: { ...ctx.ledger, lifetimeCandidates } });
    ctx.checkDeadline();
    const validated = ctx.validatePage(output, checkpoint), value = validated.data;
    const data = { ...value, candidates: [...candidates, ...value.candidates], next_cursor: null };
    if (!ctx.fits(data)) {
      ctx.restore(checkpoint);
      if (!candidates.length) ctx.fail('TOOL_RESULT_LIMIT');
      hasMore = true; truncated = true; break;
    }
    candidates.push(...value.candidates);
    value.candidates.forEach(c => lifetimeCandidates.add(c.provider_id + ':' + c.service.service_id));
    hasMore = value.has_more; truncated ||= value.truncated;
    if (!hasMore) break;
    if (!value.candidates.length || typeof value.next_cursor !== 'string' || !value.next_cursor) ctx.fail('INVALID_REFERENCE');
    cursor = value.next_cursor;
  }
  return { data: { candidates, next_cursor: null, has_more: hasMore, truncated: truncated || hasMore,
    query_context_hash: ctx.queryHash, coverage: 'eligible_database_subset' }, empty: !candidates.length };
}
module.exports = { getAiProviderSearch, AI_PROVIDER_PAGE_LIMIT, AI_PROVIDER_MAX_PAGES };
