const { taskFields, taskStateSchema } = require('../schemas/task-state.schema');
const { requestHash } = require('../orchestration/conversation-state');
const { explicitPlaceLabels } = require('../services/location.service');
const { validateNeedReferences } = require('../services/need-provenance');
const { locationAuthorization } = require('../services/location-authority.service');
const { currentObjectiveChange } = require('../services/objective-change.service');
function missingFields(state) {
  return ['category_ids', 'location_ref'].filter(field => field === 'category_ids'
    ? !state.category_ids.length || state.metadata.field_status[field] === 'unknown'
    : state.metadata.field_status[field] !== 'user_confirmed');
}
async function updateTaskState(args, ctx) {
  if (args.expected_revision !== ctx.scope.task_revision) ctx.fail('STALE_TASK_REVISION');
  const state = structuredClone(ctx.state), proposed = args.task, invalid = new Set();
  const objectiveChange = currentObjectiveChange(ctx);
  const establishedObjective = ctx.state.needs.find(need => need.id === 'basic_service');
  const nextObjective = proposed.needs.find(need => need.id === establishedObjective?.id);
  if (establishedObjective && nextObjective && requestHash(nextObjective) !== requestHash(establishedObjective)
    && (!objectiveChange || nextObjective.description !== objectiveChange.description
      || nextObjective.importance !== establishedObjective.importance)) invalid.add('needs');
  // This turn's replacement is already done when the current value matches it and a
  // needs source on this same turn backs it. Only then may empty needs preserve it.
  const replaced = Boolean(objectiveChange) && ['inferred', 'user_confirmed'].includes(ctx.state.metadata.field_status.needs)
    && ctx.state.needs.some(need => need.id === objectiveChange.need_id && need.description === objectiveChange.description)
    && ctx.state.source_refs.some(ref => ref.field === 'needs' && ref.message_id === ctx.scope.turn_id && ref.message_id === ctx.turn.id
      && ref.quote.includes(objectiveChange.description) && ctx.turn.body.includes(ref.quote));
  if (objectiveChange && !(replaced && !proposed.needs.length) && !proposed.needs.some(need => need.id === objectiveChange.need_id
    && need.description === objectiveChange.description)) invalid.add('needs');
  const ids = [...new Set([...proposed.source_refs, ...ctx.state.source_refs.filter(r => r.field === 'needs')].map(ref => ref.message_id))];
  const messages = (await ctx.client.query("SELECT id,body,structured_content,sequence_no FROM ai_messages WHERE conversation_id=$1 AND role='user' AND id=ANY($2::uuid[]) AND sequence_no<=$3 AND (processing_status='completed' OR (id=$4 AND processing_status='processing'))", [ctx.scope.conversation_id, ids, ctx.turn.sequence_no, ctx.scope.turn_id])).rows;
  const references = new Map();
  for (const ref of proposed.source_refs) {
    const message = messages.find(row => row.id === ref.message_id);
    if (!message || !message.body.includes(ref.quote)) { invalid.add(ref.field); continue; }
    const entries = references.get(ref.field) || [];
    entries.push({ ref, message }); references.set(ref.field, entries);
  }
  let location;
  if (proposed.location_ref) {
    try { location = await ctx.locationService.resolveReference(proposed.location_ref, ctx.scope, ctx.catalog, ctx.client); }
    catch { invalid.add('location_ref'); }
  }
  if (proposed.category_ids.length) {
    const categories = await ctx.catalog.activeCategories(proposed.category_ids, ctx.client);
    if (categories.length !== proposed.category_ids.length) invalid.add('category_ids');
  }
  for (const field of taskFields) {
    const value = proposed[field], previous = state[field];
    const absent = value === null || (Array.isArray(value) && !value.length);
    const changed = requestHash(value) !== requestHash(previous);
    // Null/empty are absence in a full proposal, preserving known state.
    const reconfirm = field === 'location_ref' && state.metadata.location_authority?.status === 'pending'
      && requestHash(proposed.source_refs.filter(r => r.field === field)) !== requestHash(state.source_refs.filter(r => r.field === field));
    if ((!changed && !reconfirm) || absent) continue;
    const refs = references.get(field) || [];
    if (field === 'needs') {
      const validated = validateNeedReferences(value, ctx.state, refs, messages);
      if (!validated.valid) { invalid.add(field); continue; }
      state.needs = structuredClone(value);
      state.metadata.field_status.needs = 'inferred';
      state.source_refs = state.source_refs.filter(r => r.field !== 'needs').concat(validated.refs);
      continue;
    }
    let confirmed = refs.some(({ message, ref }) => {
      const form = message.structured_content?.context;
      if (field === 'category_ids') return value.length === 1 && form?.category_id === value[0];
      if (field === 'location_ref') return location && (location.source === 'database_location'
        ? form?.location?.location_id === location.source_id
        : form?.location?.latitude === location.latitude && form?.location?.longitude === location.longitude);
      if (['budget_min_minor', 'budget_max_minor', 'currency', 'starts_at', 'ends_at', 'timezone'].includes(field)) return form?.[field] === value;
      if (field === 'verified_only') return message.body.trim().toLowerCase() === (value ? 'only verified providers' : 'allow unverified providers');
      if (field === 'require_schedule_overlap') return message.body.trim().toLowerCase() === (value ? 'require published schedule overlap' : 'schedule overlap is optional');
      return false;
    });
    const authority = field === 'location_ref' && location ? await locationAuthorization(location, refs, ctx) : null;
    if (field === 'location_ref') confirmed = Boolean(authority);
    const catalogueSelection = field === 'category_ids' && value.every(id => ctx.ledger.results.some(result =>
      result.tool_name === 'get_service_categories' && result.data.categories.some(category => category.id === id)));
    // An interpretation is labelled inferred; a quote never certifies its meaning.
    const categoryInference = catalogueSelection && refs.some(({ message, ref }) => ref.quote.trim() === message.body.trim()
      && (ref.quote.match(/\p{L}+/gu) || []).length >= 2 && !explicitPlaceLabels(message.body, ref.quote)
      && !/^[a-f0-9 -]{36,}$/i.test(ref.quote));
    const inferred = categoryInference || ['problem_description', 'urgency'].includes(field)
      && refs.some(({ ref }) => field === 'problem_description' ? ref.quote.includes(value)
        : ref.quote.trim().toLowerCase() === value);
    // Only sources at least as new as the existing source may replace a known fact.
    const priorIds = state.source_refs.filter(r => r.field === field).map(r => r.message_id);
    if (!confirmed && !inferred) { invalid.add(field); continue; }
    if (priorIds.length) {
      const positions = (await ctx.client.query('SELECT id,sequence_no FROM ai_messages WHERE conversation_id=$1 AND id=ANY($2::uuid[])',
        [ctx.scope.conversation_id, [...priorIds, ...refs.map(r => r.ref.message_id)]])).rows;
      const prior = Math.max(...positions.filter(r => priorIds.includes(r.id)).map(r => Number(r.sequence_no)));
      if (!refs.some(r => positions.some(p => p.id === r.ref.message_id && Number(p.sequence_no) >= prior))) { invalid.add(field); continue; }
    }
    state[field] = structuredClone(value);
    state.metadata.field_status[field] = confirmed ? 'user_confirmed' : 'inferred';
    if (field === 'location_ref' && location) {
      const { source_updated_at, ...metadata } = location;
      state.metadata.location = metadata;
      state.metadata.location_authority = authority;
    }
    state.source_refs = state.source_refs.filter(r => r.field !== field).concat(refs.map(r => r.ref));
  }
  // A changed problem description is still supported, but the model must keep
  // the original objective and represent the new observation independently.
  // Reject this old implicit synchronization path so bounded repair can do so.
  if (establishedObjective && state.problem_description !== ctx.state.problem_description
    && state.needs.length === 1 && requestHash(state.needs) === requestHash(ctx.state.needs)
    && !objectiveChange) invalid.add('needs');
  const missing = missingFields(state);
  const accepted = invalid.size === 0;
  // The basic job is a need even when the user has no additional preferences.
  // Reuse an already-authorized exact description and its owned provenance;
  // never derive this from an unaccepted proposal or arbitrary message meaning.
  if (accepted && !state.needs.length && state.problem_description
    && ['inferred', 'user_confirmed'].includes(state.metadata.field_status.problem_description)) {
    const sources = state.source_refs.filter(ref => ref.field === 'problem_description' && ref.quote.includes(state.problem_description));
    if (sources.length) {
      state.needs = [{ id: 'basic_service', description: state.problem_description.slice(0, 500).trimEnd(), importance: 'preference' }];
      state.metadata.field_status.needs = 'inferred';
      state.source_refs = state.source_refs.filter(ref => ref.field !== 'needs')
        .concat(sources.map(ref => ({ ...ref, field: 'needs' })));
    }
  }
  const changed = accepted && requestHash(state) !== requestHash(ctx.state);
  if (changed) {
    state.metadata.revision = ctx.scope.task_revision + 1;
    taskStateSchema.parse(state);
  }
  const output = accepted ? state : ctx.state;
  return { data: { accepted, revision: output.metadata.revision, task_state: output,
    field_status: taskFields.map(field => ({ field, status: output.metadata.field_status[field] })),
    missing_fields: accepted ? missing : missingFields(output),
    invalid_fields: [...invalid] }, workingState: changed ? state : null };
}
module.exports = { updateTaskState };
