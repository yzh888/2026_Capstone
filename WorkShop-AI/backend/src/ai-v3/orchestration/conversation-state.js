const { createHash } = require('node:crypto');
const { taskFields, taskStateSchema } = require('../schemas/task-state.schema');
const { modelIdSchema } = require('../config/models');

function initialTaskState({ locale = null, timezone = null } = {}) {
  const state = {
    problem_description: null, category_ids: [], location_ref: null,
    budget_min_minor: null, budget_max_minor: null, currency: null,
    starts_at: null, ends_at: null, timezone, urgency: null, needs: [],
    require_schedule_overlap: false, verified_only: false, source_refs: [],
    metadata: {
      schema_version: 'ai-v3-task-v1', revision: 0, locale,
      field_status: Object.fromEntries(taskFields.map((field) => [field,
        field === 'timezone' && timezone ? 'user_confirmed' : 'unknown'])),
      location: null, pending_clarification: null,
    },
  };
  return taskStateSchema.parse(state);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

function requestHash(value) {
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}

function executionMetadata(deadline) {
  return {
    schema_version: 'ai-v3-execution-v1', model: null, prompt_version: null,
    deadline_at: deadline.toISOString(), tool_rounds: 0, tool_calls: 0,
    input_tokens: null, output_tokens: null, duration_ms: null,
  };
}

const { z } = require('zod');
const executionUpdateSchema = z.object({
  model: modelIdSchema.nullable(),
  prompt_version: z.string().max(80).nullable(),
  decision_schema_version: z.string().max(80).nullable(),
  tool_rounds: z.number().int().min(0).max(12),
  attempted_tool_calls: z.number().int().min(0).max(20),
  input_tokens: z.number().int().nonnegative().nullable(),
  output_tokens: z.number().int().nonnegative().nullable(),
  duration_ms: z.number().int().nonnegative().optional(),
  stop_code: z.string().regex(/^[A-Z][A-Z0-9_]{0,79}$/).optional(),
  sdk_failure: require('../schemas/sdk-failure.schema').sdkFailureSchema.optional(),
}); // Deliberately strips all non-operational keys.
module.exports = { initialTaskState, requestHash, executionMetadata, executionUpdateSchema };
