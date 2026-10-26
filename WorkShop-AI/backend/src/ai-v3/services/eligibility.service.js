const { AppError } = require('../../utils/app-error');
const { hasActiveLocationAuthority, activeSourceIsOwned } = require('./location-authority.service');
async function requireRetrievalState(state, args, ctx) {
  const status = state.metadata.field_status;
  if (!['inferred', 'user_confirmed'].includes(status.category_ids) || !state.category_ids.length
    || status.location_ref !== 'user_confirmed' || !state.metadata.location || !hasActiveLocationAuthority(state)) {
    throw new AppError(422, 'TASK_INFORMATION_REQUIRED', 'Known category and confirmed location are required.');
  }
  if (!await activeSourceIsOwned(state, ctx)) throw new AppError(422, 'TASK_INFORMATION_REQUIRED', 'Owned service-location authorization is required.');
  if (args.category_ids && (args.category_ids.length !== state.category_ids.length
    || [...args.category_ids].sort().join() !== [...state.category_ids].sort().join())) {
    throw new AppError(409, 'TASK_CONTEXT_MISMATCH', 'Categories must match the working task.');
  }
  if (state.verified_only && status.verified_only !== 'user_confirmed') {
    throw new AppError(422, 'TASK_INFORMATION_REQUIRED', 'Verification constraint needs confirmation.');
  }
  if (state.require_schedule_overlap && status.require_schedule_overlap !== 'user_confirmed') {
    throw new AppError(422, 'TASK_INFORMATION_REQUIRED', 'Schedule constraint needs confirmation.');
  }
  const categories = await ctx.catalog.activeCategories(state.category_ids, ctx.client);
  const refs = state.source_refs.filter(ref => ref.field === 'category_ids');
  const sources = (await ctx.client.query("SELECT id,body FROM ai_messages WHERE conversation_id=$1 AND role='user' AND sequence_no<=$2 AND id=ANY($3::uuid[])",
    [ctx.scope.conversation_id, ctx.turn.sequence_no, refs.map(ref => ref.message_id)])).rows;
  if (categories.length !== state.category_ids.length || !refs.some(ref => sources.some(message => message.id === ref.message_id && message.body.includes(ref.quote)))) {
    throw new AppError(422, 'TASK_INFORMATION_REQUIRED', 'Active category with actual user provenance is required.');
  }
}
function requireTaskInterval(state, args) {
  if (['starts_at', 'ends_at', 'timezone'].some(field => state[field] === null || state.metadata.field_status[field] !== 'user_confirmed')) {
    throw new AppError(422, 'TASK_INFORMATION_REQUIRED', 'Confirmed task interval and timezone are required.');
  }
  if (Date.parse(args.starts_at) !== Date.parse(state.starts_at) || Date.parse(args.ends_at) !== Date.parse(state.ends_at) || args.timezone !== state.timezone) {
    throw new AppError(409, 'TASK_CONTEXT_MISMATCH', 'Availability must match the confirmed task interval.');
  }
}
function requireMembership(ledger, providerId, serviceId) {
  if (!ledger.candidates.has(providerId + ':' + serviceId)) throw new AppError(403, 'CANDIDATE_REQUIRED', 'Entity is outside the current candidate context.');
}
module.exports = { requireRetrievalState, requireMembership, requireTaskInterval };
