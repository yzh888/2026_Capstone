const { z } = require('zod');
const { taskSchema, taskShape, checkRanges, timezoneSchema, timestampSchema } = require('./task-state.schema');
const uuid = z.string().uuid();
const revision = z.number().int().min(0).max(2147483647);
const cursor = z.string().min(1).max(4096).nullable();
const unique = (size) => z.array(uuid).max(size).refine((a) => new Set(a).size === a.length, 'Duplicate IDs.');
const toolArgumentSchemas = Object.freeze({
  get_service_categories: z.object({
    cursor: cursor.describe('Use JSON null for the first page. For a later page, use only the exact next_cursor returned by get_service_categories in this conversation with the current task revision and the same limit. Never invent a cursor or send the string "null". If no next_cursor was returned, use JSON null.'),
    limit: z.number().int().min(1).max(50),
  }).strict(),
  resolve_location: z.object({
    country_code: z.string().regex(/^[A-Z]{2}$/).nullable(), city: z.string().trim().min(1).max(120),
    district: z.string().trim().min(1).max(120).nullable(), limit: z.number().int().min(1).max(10),
  }).strict(),
  update_task_state: z.object({ expected_revision: revision, task: taskSchema }).strict(),
  search_providers: z.object({
    task_revision: revision, category_ids: unique(6), query_text: z.string().trim().min(1).max(500).nullable(),
    cursor, limit: z.number().int().min(1).max(20),
  }).strict(),
  get_provider_details: z.object({ task_revision: revision, provider_ids: unique(5).min(1), service_ids: unique(10) }).strict(),
  check_provider_availability: z.object({
    task_revision: revision, provider_id: uuid, service_id: uuid,
    starts_at: timestampSchema, ends_at: timestampSchema, timezone: timezoneSchema,
  }).strict().refine((v) => Date.parse(v.ends_at) > Date.parse(v.starts_at)
    && Date.parse(v.ends_at) - Date.parse(v.starts_at) <= 7 * 86400000, 'Interval must be positive and at most seven days.'),
});
const toolScopeSchema = z.object({
  user_id: uuid, conversation_id: uuid, turn_id: uuid, task_revision: revision,
  call_id: z.string().min(1).max(160),
}).strict();
// Semantic model boundary is separate from legitimate internal paging callers.
// An empty strict object authorizes catalogue retrieval, never a caller token.
const modelToolArgumentSchemas = Object.freeze({ ...toolArgumentSchemas,
  get_service_categories: z.object({}).strict(),
  search_providers: toolArgumentSchemas.search_providers.omit({ task_revision: true, cursor: true, limit: true }).strict(),
  get_provider_details: toolArgumentSchemas.get_provider_details.omit({ task_revision: true }).strict(),
  check_provider_availability: z.object(Object.fromEntries(Object.entries(toolArgumentSchemas.check_provider_availability.shape)
    .filter(([key]) => key !== 'task_revision'))).strict().refine(v => Date.parse(v.ends_at) > Date.parse(v.starts_at)
      && Date.parse(v.ends_at) - Date.parse(v.starts_at) <= 7 * 86400000, 'Interval must be positive and at most seven days.'),
  update_task_state: z.object({ task: z.object({ ...Object.fromEntries(Object.entries(taskShape)
    .filter(([key]) => !['location_ref', 'source_refs'].includes(key))),
    location_selection: z.union([uuid, z.literal('current_form')]).nullable()
      .describe('Select an observed resolver location_id, or current_form for the supplied trusted form location. Null preserves known location.'),
  }).strict().superRefine(checkRanges) }).strict(),
});
module.exports = { toolArgumentSchemas, modelToolArgumentSchemas, toolScopeSchema };
