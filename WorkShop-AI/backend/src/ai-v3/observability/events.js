const { z } = require('zod');
const { modelIdSchema } = require('../config/models');
const { taskFields } = require('../schemas/task-state.schema');
const names = ['turn_started', 'response_completed', 'tool_started', 'tool_completed', 'tool_failed',
  'clarification_requested', 'turn_completed', 'turn_failed', 'semantic_proposal_failed', 'clarification_repair_requested',
  'recommendation_decision_received','recommendation_grounding_started','recommendation_grounding_failed',
  'recommendation_repair_requested','recommendation_grounding_completed','recommendation_returned','no_match_replan_requested',
  'recommendation_replan_requested','terminal_decision_received','terminal_decision_rejected','location_parser_observed',
  'unavailable_policy_rejected','unavailable_policy_repair_requested','unavailable_policy_accepted'];
const metadataSchema = z.object({
  conversation_id: z.string().uuid(), turn_id: z.string().uuid(),
  client_request_id: z.string().uuid().optional(),
  model: modelIdSchema.optional(), prompt_version: z.string().max(80).optional(),
  decision_schema_version: z.string().max(80).optional(),
  tool_name: z.enum(['get_service_categories','resolve_location','update_task_state','search_providers','get_provider_details','check_provider_availability','get_market_price_insights']).optional(),
  terminal_status: z.enum(['clarification','out_of_scope','unavailable','no_match','recommendations','pricing_analysis']).optional(),
  decision_branch: z.enum(['native','pricing_enhanced']).optional(),
  decision_source: z.literal('model_terminal').optional(),
  clarification_missing_fields: z.array(z.enum(taskFields)).max(20).optional(),
  selected_service_ids: z.array(z.string().uuid()).max(5).optional(),
  public_reason_codes: z.array(z.enum(require('../schemas/recommendation-decision.schema').caveatCodes)).max(10).optional(),
  unavailable_reason_code:z.enum(['RETRIEVAL_FAILED','EVIDENCE_VALIDATION_FAILED','INVESTIGATION_LIMIT_REACHED','DECISION_FORMAT_FAILED']).optional(),
  unavailable_reason_verified:z.boolean().optional(),
  uncertain:z.boolean().optional(),withdrawal:z.boolean().optional(),
  rule_codes:z.array(z.enum(['UNRECOGNIZED_LOCATION_INSTRUCTION','UNRECOGNIZED_CLAUSE','UNPARSED_DESTINATION',
    'CONTINUATION_WITHOUT_AUTHORITY','CATALOGUE_PUBLIC_PLACE_MENTION','CURRENT_STRUCTURED_FORM_CONFIRMATION_OVERRIDE'])).max(6).optional(),
  round: z.number().int().min(0).max(20).optional(), call: z.number().int().min(0).max(20).optional(),
  duration_ms: z.number().int().nonnegative().optional(), input_tokens: z.number().int().nonnegative().optional(),
  output_tokens: z.number().int().nonnegative().optional(), evidence_count: z.number().int().min(0).max(500).optional(),
  code: z.string().regex(/^[A-Z][A-Z0-9_]{0,79}$/).optional(),
  sdk_failure: require('../schemas/sdk-failure.schema').sdkFailureSchema.optional(),
  candidate_count:z.number().int().min(0).max(60).optional(),selected_count:z.number().int().min(0).max(5).optional(),
  search_complete:z.boolean().optional(),
  stage: z.enum(['before_dispatch', 'after_dispatch']).optional(),
  invalid_fields: z.array(z.enum([...taskFields, 'location_selection'])).max(20).optional(),
  semantic_repair_attempt: z.number().int().min(0).max(1).optional(),
}); // Unknown keys (text, arguments, reasoning, provider data) are stripped.
function createEvents(log = event => console.info(JSON.stringify(event))) {
  return (name, values) => {
    if (!names.includes(name)) return;
    const result = metadataSchema.safeParse(values);
    if (!result.success) return;
    try { log({ event: 'ai_v3.' + name, ...result.data }); } catch { /* telemetry cannot change execution */ }
  };
}
module.exports = { createEvents };
