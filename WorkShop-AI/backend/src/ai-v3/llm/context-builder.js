const { registry } = require('../tools/registry');
const { responsesSchema } = require('../schemas/decision.schema');
const { taskStateSchema } = require('../schemas/task-state.schema');
const { inputContextSchema } = require('../schemas/api.schemas');
const { createCatalogRepository } = require('../repositories/catalog.repository');
const { createToolEventRepository } = require('../repositories/tool-event.repository');
const { AppError } = require('../../utils/app-error');
const { modelTaskView, modelInputContext } = require('./model-task-view');
const { publicResponseSchema } = require('../schemas/public-response.schema');
const { outputLanguage } = require('./output-language');
const descriptions = {
  get_service_categories: 'Retrieve the active service catalogue and its factual evidence. No arguments. The server owns bounded pagination; has_more means this result is incomplete.',
  resolve_location: 'Resolve actual coarse catalogue places, preserving ambiguity. No model geographic memory.',
  update_task_state: 'Propose grounded semantic task values atomically. Select an observed resolver location_id or current_form. Textual descriptions require exact supported user wording, not paraphrases. Null/empty preserves known values; retain current booleans. accepted=false rejects every change: inspect invalid_fields and missing_fields, then correct unsupported fields using existing observations in at most one repair attempt. Server binds revision and owned provenance; ungrounded changes fail.',
  search_providers: 'Read factual eligible provider-service pairs under server-owned constraints/pagination. query_text is optional exploratory literal narrowing, not a hard task requirement. Once category/location are confirmed, normally start broad with query_text=null; text narrowing may help later. A complete empty text-filtered query cannot authorize no_match: obtain a complete base search without that extra filter first. If base candidates exist, inspect appropriate details. has_more or truncated means incomplete; no ranked recommendations.',
  get_provider_details: 'Read public facts only for current candidate members.',
  check_provider_availability: 'Read candidate overlap only for confirmed task time; never a reservation.',
};
function nativeTools() {
  return Object.values(registry).map(entry => ({ type: 'function', name: entry.name,
    description: descriptions[entry.name], strict: true, parameters: responsesSchema(entry.modelArguments) }));
}
function safeAssistant(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  // Match the existing saved-response reader's legacy model-metadata removal.
  if (value.metadata && typeof value.metadata === 'object' && !Array.isArray(value.metadata)) {
    const { model: _privateModel, ...metadata } = value.metadata;
    value = { ...value, metadata };
  }
  const result = publicResponseSchema.safeParse(value);
  if (!result.success) return null;
  const response = result.data;
  if (['recommendations', 'no_match'].includes(response.status)) return {
    status: response.status, clarification: null, historical: true, authoritative: false,
    task_revision: response.task_revision,
    recommendations: response.recommendations.map(({ provider_id, service_id, rank }) => ({ provider_id, service_id, rank })),
  };
  return { status: response.status, clarification: response.clarification };
}
function createContextBuilder({ transaction, locationService }) {
  const repository = createToolEventRepository(), catalog = createCatalogRepository();
  return async scope => transaction(async client => {
    const turn = await repository.scope(scope, client);
    const state = taskStateSchema.parse(turn.task_snapshot);
    const form = inputContextSchema.nullable().parse(turn.structured_content?.context || null);
    let trustedReference = null;
    if (form?.location) {
      const selected = form.location;
      const ref = selected.location_id ? locationService.issueLocation(selected.location_id, scope)
        : locationService.issuePoint(selected, scope);
      try {
        const resolved = await locationService.resolveReference(ref, scope, catalog, client);
        trustedReference = { selection: 'current_form', precision: resolved.precision, country_code: resolved.country_code,
          city: resolved.city, district: resolved.district };
      } catch { throw new AppError(400, 'INVALID_AI_INPUT', 'Selected location is unavailable.'); }
    }
    const recent = (await client.query("SELECT id,role,body,structured_content FROM ai_messages WHERE conversation_id=$1 AND sequence_no<$2 AND (role='assistant' OR (role='user' AND processing_status='completed')) ORDER BY sequence_no DESC LIMIT 12",
      [scope.conversation_id,turn.sequence_no])).rows;
    const history = [];
    for (const row of recent) {
      const item = row.role === 'user' ? { role: 'user', text: row.body }
        : { role: 'assistant', decision: safeAssistant(row.structured_content) };
      if (row.role === 'assistant' && !item.decision) continue;
      if (Buffer.byteLength(JSON.stringify([...history,item])) > 24000) continue;
      history.push(item);
    }
    const view = modelTaskView(state);
    const modelContext = { current_user: { text: turn.body,
      trusted_input_context: { form: modelInputContext(form), reference: trustedReference } }, working_task: view,
      current_task_revision: state.metadata.revision,
      missing_fields: ['category_ids','location_ref'].filter(f=>f==='category_ids'
        ? !state.category_ids.length || state.metadata.field_status[f]==='unknown'
        : state.metadata.field_status[f]!=='user_confirmed'),
      recent_conversation: history.reverse(), pending_clarification: view.metadata.pending_clarification,
      output_language: outputLanguage(state.metadata.locale) };
    if (Buffer.byteLength(JSON.stringify(modelContext)) > 50000) throw new AppError(503,'CONTEXT_LIMIT','AI context is too large.');
    return { state, turn, modelContext };
  });
}
module.exports = { createContextBuilder, nativeTools };
