// Read-only semantic context. Security tokens and source-message linkage stay
// in the authoritative snapshot, not in model transport or tool arguments.
function modelTaskView(state) {
  const { location_ref, source_refs, metadata, ...task } = structuredClone(state);
  const location = metadata.location;
  // The stored state has no visibility proof. Never infer that its coordinates
  // or database selector are public; matching keeps using the internal state.
  const modelLocation = location ? { source: location.source, precision: location.precision,
    country_code: location.country_code, city: location.city, district: location.district } : null;
  const pending = metadata.pending_clarification;
  const { location_authority, ...publicMetadata } = metadata;
  return { ...task, location_selection: null,
    metadata: { ...publicMetadata, location_authority: location_authority ? { status: location_authority.status, revision: location_authority.revision } : { status: 'unconfirmed', revision: 0 }, location: modelLocation,
      pending_clarification: pending ? { missing_fields: pending.missing_fields, question: pending.question } : null } };
}
function modelInputContext(form) {
  if (!form) return null;
  const view = structuredClone(form);
  // current_form is the existing semantic selector. Its ID/point/label remain
  // in the owned input for the binder, not in the model's structured transport.
  if (view.location) view.location = { precision: view.location.precision };
  return view;
}
module.exports = { modelTaskView, modelInputContext };
