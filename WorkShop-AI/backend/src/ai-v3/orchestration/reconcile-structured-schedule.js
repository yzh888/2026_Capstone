const { z } = require('zod');
const { inputContextSchema, parseInput } = require('../schemas/api.schemas');
const { taskStateSchema } = require('../schemas/task-state.schema');
const { requireStructuredSchedule } = require('../services/structured-schedule.service');

// Called only after owned admission has inserted the real user message. Its
// structured context, not text interpretation or model metadata, is authority.
function reconcileStructuredSchedule(state, turn) {
  const working = taskStateSchema.parse(state);
  const form = turn.structured_content?.context;
  if (form == null) return { state: working, changed: false };
  const context = parseInput(inputContextSchema, form);
  const fields = ['starts_at', 'ends_at', 'timezone'].filter(field => context[field] != null);
  if (!fields.length) return { state: working, changed: false };
  requireStructuredSchedule(working, context);
  const source = z.object({ id: z.string().uuid(), role: z.literal('user'),
    body: z.string().min(1).max(2000) }).parse(turn);
  const changed = fields.some(field => {
    const refs = working.source_refs.filter(ref => ref.field === field);
    return working[field] !== context[field] || working.metadata.field_status[field] !== 'user_confirmed'
      || refs.length !== 1 || refs[0].message_id !== source.id || refs[0].quote !== source.body;
  });
  if (!changed) return { state: working, changed: false };
  for (const field of fields) {
    working[field] = context[field];
    working.metadata.field_status[field] = 'user_confirmed';
  }
  // Replace sources for this submitted bundle together; retain unrelated facts.
  // The exact body quote anchors the owned form, which holds the field values.
  const retained = working.source_refs.filter(ref => !fields.includes(ref.field));
  // The existing basic-service derivation keeps need sources last. Preserve that
  // order so a later null/no-op proposal cannot create an order-only revision.
  working.source_refs = retained.filter(ref => ref.field !== 'needs')
    .concat(fields.map(field => ({ field, message_id: source.id, quote: source.body })),
      retained.filter(ref => ref.field === 'needs'));
  working.metadata.revision += 1;
  return { state: taskStateSchema.parse(working), changed: true };
}

module.exports = { reconcileStructuredSchedule };
