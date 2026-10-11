const { validateToolResult } = require('../schemas/tool-results.schemas');
const { modelTaskView } = require('./model-task-view');
const { searchScope, searchSemantics } = require('../services/search-semantics.service');
const errorCodes = new Set(['UNKNOWN_TOOL', 'INVALID_TOOL_ARGUMENTS', 'INVALID_REFERENCE', 'TOOL_EXECUTION_FAILED',
  'STALE_TASK_REVISION', 'TOOL_CALL_CONFLICT', 'TOOL_CALL_IN_PROGRESS', 'TOOL_CALL_LIMIT', 'TURN_NOT_ACTIVE',
  'TURN_DEADLINE_EXCEEDED', 'CANDIDATE_REQUIRED', 'CANDIDATE_UNAVAILABLE', 'FACT_LIMIT_EXCEEDED',
  'TOOL_RESULT_LIMIT', 'TASK_INFORMATION_REQUIRED', 'TASK_CONTEXT_MISMATCH']);

// This transport view is never evidence authority. The dispatcher persists the
// complete envelope; final grounding reads and revalidates that server ledger.
// Validation precedes projection, including provenance, identity and TTL checks.
function projectModelObservation(envelope, args) {
  const result = validateToolResult(envelope);
  const data = structuredClone(result.data);
  if (data && ['get_service_categories', 'search_providers'].includes(result.tool_name)) data.next_cursor = null;
  if (data && result.tool_name === 'search_providers') delete data.query_context_hash;
  if (data && result.tool_name === 'resolve_location') data.matches = data.matches.map(({ location_ref, ...match }) => match);
  if (data && result.tool_name === 'update_task_state') data.task_state = modelTaskView(data.task_state);
  const view = {
    tool_name: result.tool_name,
    status: result.status,
    task_revision: result.task_revision,
    data,
    evidence_count: result.evidence.length,
    error: result.error ? { code: errorCodes.has(result.error.code) ? result.error.code : 'TOOL_EXECUTION_FAILED',
      retryable: result.error.retryable } : null,
  };
  if(['search_providers','get_provider_details','check_provider_availability'].includes(result.tool_name)){
    // Citation selectors, not provenance/authority or duplicated factual prose.
    view.fact_references=result.evidence.map(({id,fact_path,provider_id,service_id})=>({id,fact_path,provider_id,service_id}));
  }
  if(result.tool_name==='search_providers'&&result.status!=='error'&&args!==undefined){
    view.search=searchSemantics(result,searchScope(args));
  }
  return view;
}
module.exports = { projectModelObservation };
