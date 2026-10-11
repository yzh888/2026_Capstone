// Read-only semantic context. Security tokens and source-message linkage stay
// in the authoritative snapshot, not in model transport or tool arguments.
function modelTaskView(state) {
  const { location_ref, source_refs, metadata, ...task } = structuredClone(state);
  const location = metadata.location;
  const { ref, ...publicLocation } = location || {};
  const pending = metadata.pending_clarification;
  return { ...task, location_selection: location?.source_id || null,
    metadata: { ...metadata, location: location ? publicLocation : null,
      pending_clarification: pending ? { missing_fields: pending.missing_fields, question: pending.question } : null } };
}
module.exports = { modelTaskView };
