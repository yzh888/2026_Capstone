const { z } = require('zod');
const { publicLocationAuthoritySchema } = require('./location-authority.schema');
const { timezoneSchema, timestampSchema, moneySchema, currencySchema } = require('./task-state.schema');

const uuid = z.string().uuid();
const localeSchema = z.string().min(2).max(35).refine((value) => {
  try { return Intl.getCanonicalLocales(value).length === 1; } catch { return false; }
}, 'Use a valid locale.');
const createConversationSchema = z.object({
  client_request_id: uuid,
  locale: localeSchema.nullable().optional().default(null),
  timezone: timezoneSchema.nullable().optional().default(null),
}).strict();
const locationSchema = z.object({
  location_id: uuid.nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  label: z.string().trim().min(1).max(160).nullable().optional(),
  precision: z.enum(['user_point', 'area_centre']),
}).strict().superRefine((v, ctx) => {
  if ((v.latitude != null) !== (v.longitude != null)) {
    ctx.addIssue({ code: 'custom', path: ['longitude'], message: 'Coordinates must be supplied together.' });
  }
  if (!v.location_id && (v.latitude == null || v.longitude == null)) {
    ctx.addIssue({ code: 'custom', path: ['location_id'], message: 'Supply a database location ID or coordinates.' });
  }
  if (v.location_id && (v.latitude != null || v.longitude != null)) {
    ctx.addIssue({ code: 'custom', path: ['latitude'], message: 'Database location coordinates must be resolved by the server.' });
  }
});
const objectiveChangeSchema = z.object({
  action: z.literal('replace'),
  need_id: z.string().min(1).max(80),
  description: z.string().trim().min(1).max(500),
}).strict();
const inputContextSchema = z.object({
  objective_change: objectiveChangeSchema.optional(),
  category_id: uuid.nullable().optional(),
  location: locationSchema.nullable().optional(),
  budget_min_minor: moneySchema.nullable().optional(),
  budget_max_minor: moneySchema.nullable().optional(),
  currency: currencySchema.nullable().optional(),
  starts_at: timestampSchema.nullable().optional(),
  ends_at: timestampSchema.nullable().optional(),
  timezone: timezoneSchema.nullable().optional(),
}).strict().superRefine((v, ctx) => {
  if (v.budget_min_minor != null && v.budget_max_minor != null && v.budget_min_minor > v.budget_max_minor) {
    ctx.addIssue({ code: 'custom', path: ['budget_max_minor'], message: 'Invalid budget range.' });
  }
  if ((v.starts_at != null) !== (v.ends_at != null)
      || (v.starts_at && v.ends_at && Date.parse(v.ends_at) <= Date.parse(v.starts_at))) {
    ctx.addIssue({ code: 'custom', path: ['ends_at'], message: 'Supply a valid start/end interval.' });
  }
});
const submitMessageSchema = z.object({
  pricing_selection: require('../../pricing/declaration-contract').selectionSchema.optional(),
  pricing_response_version: z.enum(['pricing-product-v1','pricing-product-v2']).optional(),
  client_request_id: uuid,
  expected_revision: z.number().int().nonnegative(),
  text: z.string().trim().min(1).max(2000),
  context: inputContextSchema.nullable().optional().default(null),
}).strict();
const conversationParamsSchema = z.object({ id: uuid }).strict();
const conversationQuerySchema = z.object({
  cursor: z.string().regex(/^[1-9]\d{0,5}$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  turn_id: uuid.optional(),
}).strict();
const emptyBodySchema = z.object({}).strict();
const { decisionSchema } = require('./decision.schema');
const phase3ResponseSchema = z.object({
  status: z.enum(['clarification', 'out_of_scope', 'unavailable']),
  clarification: decisionSchema.shape.clarification,
  message: z.enum([
    'Please answer the task question to continue.',
    'I can help with local service requests in Türkiye.',
    'AI assistance is unavailable. You can use manual search.',
  ]),
  next_action: z.enum(['answer_clarification', 'manual_search']),
  task_revision: z.number().int().nonnegative(),
  metadata: z.object({ prompt_version: z.string().max(80).nullable(), location_authority: publicLocationAuthoritySchema.optional(),
    schema_version: z.literal('ai-v3-phase3-decision-v1') }).strict(),
}).strict().superRefine((value, ctx) => {
  if (!decisionSchema.safeParse({status:value.status,clarification:value.clarification}).success
    || value.next_action !== (value.status === 'clarification' ? 'answer_clarification' : 'manual_search')) {
    ctx.addIssue({code:'custom',message:'Invalid safe Phase 3 response.'});
  }
});

function parseInput(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    const { AppError } = require('../../utils/app-error');
    throw new AppError(400, 'INVALID_AI_INPUT', 'Invalid AI conversation input.',
      result.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })));
  }
  return result.data;
}

module.exports = {
  createConversationSchema, submitMessageSchema, conversationParamsSchema,
  conversationQuerySchema, emptyBodySchema, inputContextSchema, objectiveChangeSchema, phase3ResponseSchema, parseInput,
};
