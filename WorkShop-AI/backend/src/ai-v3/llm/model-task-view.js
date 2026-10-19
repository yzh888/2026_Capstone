// Read-only semantic context. Security tokens and source-message linkage stay
// in the authoritative snapshot, not in model transport or tool arguments.
function modelTaskView(state) {
  const { location_ref, source_refs, metadata, ...task } = structuredClone(state);
  const location = metadata.location;
  const { ref, ...publicLocation } = location || {};
  const pending = metadata.pending_clarification;
  const { location_authority, ...publicMetadata } = metadata;
  return { ...task, location_selection: location_authority?.status === 'active' ? location?.source_id || null : null,
    metadata: { ...publicMetadata, location_authority: location_authority ? { status: location_authority.status, revision: location_authority.revision } : { status: 'unconfirmed', revision: 0 }, location: location ? publicLocation : null,
      pending_clarification: pending ? { missing_fields: pending.missing_fields, question: pending.question } : null } };
}
module.exports = { modelTaskView };
