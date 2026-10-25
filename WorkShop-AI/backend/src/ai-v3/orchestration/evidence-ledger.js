const { requestHash } = require('./conversation-state');
const { validateToolResult } = require('../schemas/tool-results.schemas');
const { toolArgumentSchemas } = require('../schemas/tool-arguments.schemas');
const { taskStateSchema } = require('../schemas/task-state.schema');
const { AppError } = require('../../utils/app-error');
const { searchScope } = require('../services/search-semantics.service');
function toolContext(scope, state, args) {
  return { conversation_id: scope.conversation_id, turn_id: scope.turn_id, task_revision: scope.task_revision,
    task: state, arguments: { ...args, ...('cursor' in args ? { cursor: null } : {}) } };
}
async function loadEvidenceLedger(scope, repository, client, now = Date.now()) {
  const turn = await repository.scope(scope, client);
  const state = taskStateSchema.parse(turn.task_snapshot);
  if (state.metadata.revision !== scope.task_revision) throw new AppError(409, 'STALE_TASK_REVISION', 'Working revision has changed.');
  const rows = await repository.listLegacyEvidence(scope, client);
  const facts = new Map(), candidates = new Map(), results = [], lifetimeCandidates = new Set(), searchScopes = new Map();
  for (const row of rows) {
    if (row.status !== 'completed') continue;
    if (row.conversation_id !== scope.conversation_id || row.turn_id !== scope.turn_id) throw new Error('Foreign event.');
    // Pricing has its own strict aggregate ledger. It never grants facts,
    // candidate membership or recommendation citations in this legacy ledger.
    if (row.tool_name === 'get_market_price_insights') continue;
    let args, result;
    try {
      if (Buffer.byteLength(JSON.stringify(row.result), 'utf8') > 65536) throw new Error('Oversized event.');
      args = Object.hasOwn(toolArgumentSchemas, row.tool_name) && toolArgumentSchemas[row.tool_name].parse(row.arguments);
      if (!args) throw new Error('Unregistered completed event.');
      result = validateToolResult(row.result);
      if (result.tool_event_id !== row.id || result.tool_name !== row.tool_name || result.tool_version !== row.tool_version
        || result.task_revision !== row.task_revision || result.status === 'error'
        || row.task_revision > scope.task_revision || ('task_revision' in args && args.task_revision !== row.task_revision)) throw new Error('Event envelope mismatch.');
      if (Date.parse(result.observed_at) > now + 1000) throw new Error('Future observation.');
      if (row.task_revision === scope.task_revision) {
        const hash = requestHash(toolContext(scope, state, args));
        if (result.evidence.some(e => e.query_context_hash !== hash)) throw new Error('Incompatible evidence context.');
        // Empty searches have no fact envelopes, so bind their own hash too.
        if (result.tool_name === 'search_providers' && result.data.query_context_hash !== hash) throw new Error('Incompatible search context.');
      }
    } catch (error) {
      // Invalid old history grants neither membership nor lifetime observations.
      // Malformed current-context history still makes grounding fail closed.
      if (row.task_revision === scope.task_revision) throw error;
      continue;
    }
    if (result.tool_name === 'search_providers') for (const candidate of result.data.candidates) {
      lifetimeCandidates.add(candidate.provider_id + ':' + candidate.service.service_id);
    }
    if (lifetimeCandidates.size > 60) throw new Error('Lifetime turn candidate limit exceeded.');
    if (row.task_revision !== scope.task_revision || Date.parse(result.expires_at) <= now) continue;
    for (const evidence of result.evidence) {
      if (facts.has(evidence.id)) throw new Error('Duplicate evidence identity.');
      facts.set(evidence.id, evidence);
    }
    if (result.tool_name === 'search_providers') for (const candidate of result.data.candidates) {
      candidates.set(candidate.provider_id + ':' + candidate.service.service_id, candidate);
    }
    if (result.tool_name === 'search_providers') searchScopes.set(result.tool_event_id, searchScope(args));
    results.push(result);
  }
  return { facts, candidates, results, lifetimeCandidates, searchScopes,
    context: { user_id: scope.user_id, conversation_id: scope.conversation_id, turn_id: scope.turn_id, task_revision: scope.task_revision } };
}
module.exports = { loadEvidenceLedger, toolContext };
