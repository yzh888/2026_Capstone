const { z } = require('zod');
const status = z.enum(['unconfirmed', 'pending', 'active']);
const revision = z.number().int().min(0).max(2147483647);
const publicLocationAuthoritySchema = z.object({ status, revision }).strict().superRefine((value, ctx) => {
  if (value.status === 'active' && value.revision < 1) ctx.addIssue({ code: 'custom', path: ['revision'], message: 'Active authority requires an established epoch.' });
});
const locationAuthoritySchema = z.object({ status, revision,
  source_message_id: z.string().uuid().nullable(), source_sequence_no: z.number().int().nonnegative(),
  quotes: z.array(z.string().min(1).max(2000)).max(16),
  kind: z.enum(['service_text', 'structured', 'clarification', 'conflict', 'uncertain', 'withdrawal']).nullable(),
  target_location_id: z.string().uuid().nullable(), active_ref: z.string().min(1).max(160).nullable(),
  clarification_message_id: z.string().uuid().nullable(),
}).strict();
const unconfirmedLocationAuthority = () => ({ status: 'unconfirmed', revision: 0, source_message_id: null,
  source_sequence_no: 0, quotes: [], kind: null, target_location_id: null, active_ref: null, clarification_message_id: null });
function publicLocationAuthority(state) {
  const value = state.metadata.location_authority;
  return publicLocationAuthoritySchema.parse(value ? { status: value.status, revision: value.revision } : { status: 'unconfirmed', revision: 0 });
}
function publicTaskState(state) {
  return { ...state, metadata: { ...state.metadata, location_authority: publicLocationAuthority(state) } };
}
module.exports = { locationAuthoritySchema, publicLocationAuthoritySchema, unconfirmedLocationAuthority, publicLocationAuthority, publicTaskState };
