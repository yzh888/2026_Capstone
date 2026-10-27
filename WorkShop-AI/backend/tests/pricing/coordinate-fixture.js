'use strict';
const {fixture, clone} = require('./d3b2-fixture');
const {seal} = require('./helpers');
async function pointFixture(latitude, longitude) {
  const f = await fixture(), point = {latitude, longitude};
  const ref = f.owned.locationService.issuePoint(point, f.scope);
  const resolved = await f.owned.locationService.resolveReference(ref, f.scope, f.owned.catalog, f.client());
  const s = f.owned.state;
  s.location_ref = ref;
  s.metadata.location = {...resolved}; delete s.metadata.location.source_updated_at;
  Object.assign(s.metadata.location_authority, {source_message_id:f.scope.turn_id, source_sequence_no:3,
    quotes:[f.body.text], target_location_id:null, active_ref:ref});
  s.source_refs = s.source_refs.filter(r => r.field !== 'location_ref').concat({
    field:'location_ref', message_id:f.scope.turn_id, quote:f.body.text,
  });
  Object.assign(f.h.input.context.geography, {location_ref:ref,
    point:{latitude:String(resolved.latitude), longitude:String(resolved.longitude)},
    summary:{...f.h.input.context.geography.summary, country_code:null, city:null, district:null, input_precision:'user_point'}});
  seal(f.h.input);
  for (const row of f.shared.sourceRows) for (const area of row.areas) {
    area.latitude = String(latitude); area.longitude = String(longitude);
  }
  const admitted = await f.start();
  f.db.turn.structured_content.context = {location:{...point, precision:'user_point'}};
  return {f, admitted, point, ref};
}
module.exports = {pointFixture};
