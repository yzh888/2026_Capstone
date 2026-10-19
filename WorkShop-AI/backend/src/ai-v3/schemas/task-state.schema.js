const { z } = require('zod');
const { locationAuthoritySchema, unconfirmedLocationAuthority } = require('./location-authority.schema');

const uuid = z.string().uuid();
const timezoneSchema = z.string().min(1).max(64).refine((value) => {
  // Reject numeric offsets and informal abbreviations; keep canonical IANA IDs.
  if (value !== 'UTC' && !value.includes('/')) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: value }).format(); return true; }
  catch { return false; }
}, 'Use a valid IANA timezone.');
const timestampSchema = z.string().datetime({ offset: true });
const moneySchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const currencySchema = z.string().regex(/^[A-Z]{3}$/);
const taskFields = [
  'problem_description', 'category_ids', 'location_ref', 'budget_min_minor',
  'budget_max_minor', 'currency', 'starts_at', 'ends_at', 'timezone', 'urgency',
  'needs', 'require_schedule_overlap', 'verified_only',
];

function checkRanges(value, ctx) {
  if (value.budget_min_minor != null && value.budget_max_minor != null
      && value.budget_min_minor > value.budget_max_minor) {
    ctx.addIssue({ code: 'custom', path: ['budget_max_minor'], message: 'Budget maximum must be at least the minimum.' });
  }
  if ((value.starts_at != null) !== (value.ends_at != null)) {
    ctx.addIssue({ code: 'custom', path: ['ends_at'], message: 'Supply both start and end timestamps.' });
  }
  if (value.starts_at && value.ends_at && Date.parse(value.ends_at) <= Date.parse(value.starts_at)) {
    ctx.addIssue({ code: 'custom', path: ['ends_at'], message: 'End must follow start.' });
  }
}

const taskShape = {
  problem_description: z.string().trim().min(1).max(2000).nullable(),
  category_ids: z.array(uuid).max(6).refine((ids) => new Set(ids).size === ids.length, 'Duplicate categories.'),
  location_ref: z.string().min(1).max(160).nullable(),
  budget_min_minor: moneySchema.nullable(),
  budget_max_minor: moneySchema.nullable(),
  currency: currencySchema.nullable(),
  starts_at: timestampSchema.nullable(),
  ends_at: timestampSchema.nullable(),
  timezone: timezoneSchema.nullable(),
  urgency: z.enum(['low', 'normal', 'high']).nullable(),
  needs: z.array(z.object({
    id: z.string().min(1).max(80),
    description: z.string().trim().min(1).max(500),
    importance: z.enum(['hard', 'preference']),
  }).strict()).max(12).refine((needs) => new Set(needs.map((n) => n.id)).size === needs.length, 'Duplicate need IDs.'),
  require_schedule_overlap: z.boolean(),
  verified_only: z.boolean(),
  source_refs: z.array(z.object({
    field: z.enum(taskFields), message_id: uuid, quote: z.string().min(1).max(2000),
  }).strict()).max(40),
};
const taskSchema = z.object(taskShape).strict().superRefine(checkRanges);
const statusShape = Object.fromEntries(taskFields.map((key) => [key, z.enum(['unknown', 'inferred', 'user_confirmed'])]));
const taskStateSchema = z.object({
  ...taskShape,
  metadata: z.object({
    schema_version: z.literal('ai-v3-task-v1'),
    revision: z.number().int().nonnegative(),
    locale: z.string().min(2).max(35).nullable(),
    field_status: z.object(statusShape).strict(),
    location: z.object({
      ref: z.string().min(1).max(160),
      source: z.enum(['user_selected_coordinates', 'database_location']),
      precision: z.enum(['user_point', 'area_centre']),
      source_id: uuid.nullable(),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      country_code: z.string().regex(/^[A-Z]{2}$/).nullable(),
      city: z.string().min(1).max(120).nullable(),
      district: z.string().min(1).max(120).nullable(),
    }).strict().nullable(),
    pending_clarification: z.object({
      assistant_message_id: uuid,
      missing_fields: z.array(z.enum(taskFields)).max(taskFields.length),
      question: z.string().min(1).max(500),
    }).strict().nullable(),
    location_authority: locationAuthoritySchema.default(unconfirmedLocationAuthority),
  }).strict(),
}).strict().superRefine((value, ctx) => {
  checkRanges(value, ctx);
  if ((value.location_ref === null) !== (value.metadata.location === null)
      || (value.metadata.location && value.location_ref !== value.metadata.location.ref)) {
    ctx.addIssue({ code: 'custom', path: ['location_ref'], message: 'Location reference must match server metadata.' });
  }
  const authority = value.metadata.location_authority;
  if (authority.status === 'active' && (authority.revision < 1 || !authority.source_message_id || !authority.quotes.length
    || authority.source_sequence_no < 1 || !['structured', 'service_text', 'clarification'].includes(authority.kind)
    || authority.active_ref !== value.location_ref || !value.location_ref
    || value.metadata.field_status.location_ref !== 'user_confirmed'
    || authority.target_location_id !== value.metadata.location?.source_id)) {
    ctx.addIssue({ code: 'custom', path: ['metadata', 'location_authority'], message: 'Invalid active location authority.' });
  }
  if (authority.status !== 'active' && authority.active_ref !== null) {
    ctx.addIssue({ code: 'custom', path: ['metadata', 'location_authority'], message: 'Inactive location authority cannot grant a reference.' });
  }
});

module.exports = { taskFields, taskShape, checkRanges, taskSchema, taskStateSchema, timezoneSchema, timestampSchema, moneySchema, currencySchema };
