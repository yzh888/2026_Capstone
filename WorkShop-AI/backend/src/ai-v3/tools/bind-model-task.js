const { taskFields } = require('../schemas/task-state.schema');
const { requestHash } = require('../orchestration/conversation-state');
const { explicitPlaceLabels } = require('../services/location.service');
const { AppError } = require('../../utils/app-error');
const { bindNeedReferences } = require('../services/need-provenance');
const { hasActiveLocationAuthority } = require('../services/location-authority.service');

// Bind sources, never interpret intent. The existing trusted handler remains the
// authority on confirmation/inference and source recency, including place ambiguity.
async function bindModelTask(proposal, ctx) {
  const { location_selection, ...semantic } = proposal;
  const rejectSelection = () => {
    const error = new AppError(409, 'CANDIDATE_REQUIRED', 'Internal tool request cannot be completed.');
    error.semanticDiagnostic = { stage: 'before_dispatch', invalid_fields: ['location_selection'],
      preserveLocation: Boolean(hasActiveLocationAuthority(ctx.state)
        && (location_selection === ctx.state.metadata.location?.source_id || location_selection === 'current_form')) };
    throw error;
  };
  let locationRef = ctx.state.location_ref, location = null;
  if (location_selection === 'current_form') {
    const selected = ctx.turn.structured_content?.context?.location;
    if (!selected) rejectSelection();
    locationRef = selected.location_id ? ctx.locationService.issueLocation(selected.location_id, ctx.scope)
      : ctx.locationService.issuePoint(selected, ctx.scope);
  } else if (location_selection !== null) {
    const observed = ctx.ledger.results.flatMap(result => result.tool_name === 'resolve_location'
      ? result.data.matches.filter(match => match.location_id === location_selection) : []);
    if (!observed.length) rejectSelection();
    // Tokens were validated with the owned current ledger, not supplied by the model.
    locationRef = observed.at(-1).location_ref;
  }
  if (locationRef) location = await ctx.locationService.resolveReference(locationRef, ctx.scope, ctx.catalog, ctx.client);
  const task = { ...semantic, location_ref: locationRef, source_refs: structuredClone(ctx.state.source_refs) };
  const messages = (await ctx.client.query("SELECT id,body,structured_content,sequence_no FROM ai_messages WHERE conversation_id=$1 AND role='user' AND sequence_no<=$2 AND (processing_status='completed' OR (id=$3 AND processing_status='processing')) ORDER BY sequence_no DESC LIMIT 13",
    [ctx.scope.conversation_id, ctx.turn.sequence_no, ctx.scope.turn_id])).rows;
  for (const field of taskFields) {
    ctx.checkDeadline();
    const value = task[field];
    if (value === null || (Array.isArray(value) && !value.length) || (requestHash(value) === requestHash(ctx.state[field])
      && !(field === 'location_ref' && location_selection !== null && ctx.state.metadata.location_authority?.status === 'pending'))) continue;
    task.source_refs = task.source_refs.filter(ref => ref.field !== field);
    if (field === 'needs') {
      // Previously authorized items may predate the bounded recent transcript.
      // Re-read only their bounded, owned references; never broaden model text.
      const priorIds = [...new Set(ctx.state.source_refs.filter(r => r.field === 'needs').map(r => r.message_id))];
      const prior = (await ctx.client.query("SELECT id,body,sequence_no FROM ai_messages WHERE conversation_id=$1 AND role='user' AND id=ANY($2::uuid[]) AND sequence_no<=$3 AND (processing_status='completed' OR (id=$4 AND processing_status='processing'))",
        [ctx.scope.conversation_id, priorIds, ctx.turn.sequence_no, ctx.scope.turn_id])).rows;
      task.source_refs.push(...bindNeedReferences(value, ctx.state, [...new Map([...messages, ...prior].map(m => [m.id, m])).values()]));
      continue;
    }
    let bound = false;
    for (const message of messages) {
      const form = message.structured_content?.context;
      const quotes = [...new Set([message.body, ...message.body.split(/[.!?\n;]+/u).map(clause => clause.trim())])]
        .filter(quote => quote && quote.length <= 2000 && message.body.includes(quote));
      for (const quote of quotes) {
        const confirmed = field === 'category_ids' ? value.length === 1 && form?.category_id === value[0]
          : field === 'location_ref' ? location && (location.source === 'database_location'
            ? form?.location?.location_id === location.source_id
            : form?.location?.latitude === location.latitude && form?.location?.longitude === location.longitude)
          : ['budget_min_minor', 'budget_max_minor', 'currency', 'starts_at', 'ends_at', 'timezone'].includes(field) ? form?.[field] === value
          : field === 'verified_only' ? message.body.trim().toLowerCase() === (value ? 'only verified providers' : 'allow unverified providers')
          : field === 'require_schedule_overlap' ? message.body.trim().toLowerCase() === (value ? 'require published schedule overlap' : 'schedule overlap is optional')
          : false;
        const inferred = field === 'problem_description' ? quote.includes(value)
          : field === 'urgency' ? quote.trim().toLowerCase() === value
          : field === 'category_ids' ? value.every(id => ctx.ledger.results.some(result => result.tool_name === 'get_service_categories'
              && result.data.categories.some(category => category.id === id)))
            && quote.trim() === message.body.trim() && (quote.match(/\p{L}+/gu) || []).length >= 2
            && !explicitPlaceLabels(message.body, quote) && !/^[a-f0-9 -]{36,}$/i.test(quote)
          : field === 'location_ref' ? Boolean(explicitPlaceLabels(message.body, quote)) : false;
        if (field === 'location_ref') {
          const authority = ctx.state.metadata.location_authority;
          if (authority?.status !== 'pending' || authority.source_message_id !== message.id
            || message.id !== ctx.scope.turn_id || !authority.quotes.includes(quote)) continue;
          if (!['structured', 'service_text', 'clarification'].includes(authority.kind)) continue;
        } else if (!confirmed && !inferred) continue;
        task.source_refs.push({ field, message_id: message.id, quote });
        bound = true; break;
      }
      if (bound) break;
    }
    // No eligible source leaves no reference: trusted validation rejects that field.
  }
  return { expected_revision: ctx.state.metadata.revision, task };
}
module.exports = { bindModelTask };
