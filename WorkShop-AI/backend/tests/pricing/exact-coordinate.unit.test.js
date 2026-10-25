'use strict';
const {pointFixture} = require('./coordinate-fixture');
const {clone, uuid, seal, base} = require('./helpers');
const {sameTaskState} = require('../../src/ai-v3/services/pricing-task-state');
const {geographySchema} = require('../../src/pricing/schemas');
const {digest, canonicalStringify} = require('../../src/pricing/primitives');
const {queryIdentity} = require('../../src/pricing/source-contract');
const {SQL, PUBLIC_LISTING_SQL} = require('./d3b2-fixture');
const {modelTaskView} = require('../../src/ai-v3/llm/model-task-view');
function geography(latitude) { const g = base().context.geography; g.point.latitude = latitude; return g; }

test.each(['41.1234567','-41.1234567','41.123456','-41.123456','89.99999999999999',
  '-90','90','1e-7','-5e-324','0'])('lossless bounded coordinate %s retains its bytes', value => {
  const g = geography(value); expect(geographySchema.parse(g).point.latitude).toBe(value);
});
test.each(['',' ',' 41','+41','041','41.0','41.000000','-0','-0.0','NaN','Infinity','-Infinity',
  '91','-91','1e-999','1e+1','1E-7','0.0000001','90.000000000000001','41.123456700000001',41.1234567,null])
('invalid or aliased coordinate %s is refused', value => {
  expect(geographySchema.safeParse(geography(value)).success).toBe(false);
});
test('old persisted string hash domains and deterministic fixture commitments are unchanged', () => {
  const i = base();
  expect(digest(i)).toBe('63fd43542ce99bb0063376237decd5803202cd30235606f3758ae15bb97f4fa9');
  expect(i.context.context_hash).toBe('b1f112a583233cd117230970d851db9a7c51b198d4b8540ba8dd7952706f2d74');
  expect(queryIdentity(i.context,i.policy)).toBe('368c456f9e2076367d0e3807766753f0733c5659568e8e43293f1dd4cc0cbc7c');
  expect(() => canonicalStringify({latitude:41.1234567})).toThrow('canonical JSON');
});
test('typed equality is exact, property-order independent and never normalizes a state', async () => {
  const {f} = await pointFixture(41.1234567,29.7654321), a = f.db.turn.task_snapshot;
  expect(sameTaskState(a,clone(a))).toBe(true);
  expect(sameTaskState(a,Object.fromEntries(Object.entries(clone(a)).reverse()))).toBe(true);
  for (const mutate of [
    b => {b.metadata.location.latitude=41.1234568;},
    b => {b.metadata.location.longitude=29.7654322;},
    b => {b.metadata.revision++;},
    b => {b.problem_description='different';},
    b => {b.needs[0].description+=' ';},
    b => {b.metadata.location.latitude=String(b.metadata.location.latitude);},
  ]) {const b=clone(a); mutate(b); expect(sameTaskState(a,b)).toBe(false);}
  for (const value of [NaN,Infinity,-Infinity]) {
    const b=clone(a);b.metadata.location.latitude=value;expect(sameTaskState(b,clone(b))).toBe(false);
  }
  const invalid=clone(a);invalid.extra=true;expect(()=>sameTaskState(invalid,clone(invalid))).toThrow();
  const negative=clone(a);negative.metadata.location.latitude=-0;
  const zero=clone(negative);zero.metadata.location.latitude=0;expect(sameTaskState(negative,zero)).toBe(false);
});

test.each(['coordinate','reference','owner','conversation','revoked','revision','snapshot','authority_point'])
('reject %s before counting, reserving or source acquisition', async kind => {
  const {f,admitted:l} = await pointFixture(41.1234567,29.7654321), scope=clone(l.scope);
  if(kind==='coordinate') {f.h.input.context.geography.point.latitude='41.1234568';seal(f.h.input);}
  if(kind==='reference') {f.h.input.context.geography.location_ref=f.owned.locationService.issuePoint({latitude:41.1234568,longitude:29.7654321},scope);seal(f.h.input);}
  if(kind==='owner')scope.user_id=uuid(9999);
  if(kind==='conversation')scope.conversation_id=uuid(9999);
  if(kind==='revoked')Object.assign(f.db.turn.task_snapshot.metadata.location_authority,{status:'unconfirmed',active_ref:null});
  if(kind==='revision')scope.task_revision++;
  if(kind==='snapshot') {
    const authority=await f.authorityProvider.resolve(scope,f.client());
    f.authorityProvider.resolve.mockResolvedValue(authority);
    f.db.turn.task_snapshot.budget_max_minor=123;
  }
  if(kind==='authority_point') {
    const authority=await f.authorityProvider.resolve(scope,f.client());
    authority.state.metadata.location.latitude=41.1234568;
    f.authorityProvider.resolve.mockResolvedValue(authority);
  }
  const result=await f.integration.dispatch({}, {...scope,call_id:'reject'},l.ticket,l.runtime);
  expect(result).toMatchObject({status:'unavailable',statistics:null,insight_ref:null});
  expect(JSON.stringify(result)).not.toMatch(/insufficient_data|no_match/);
  expect(f.shared.toolCalls).toBe(0);expect(f.shared.rows).toHaveLength(0);
  expect(f.shared.queries.filter(q=>q.text===SQL.reserve||q.text===PUBLIC_LISTING_SQL)).toHaveLength(0);
});
test('a second call does not acquire again; exact private coordinates stay out of model projection', async () => {
  const {f,admitted:l}=await pointFixture(-41.1234567,-29.7654321);
  const first=await f.integration.dispatch({}, {...l.scope,call_id:'first'},l.ticket,l.runtime);
  expect(first.insight_ref).toEqual(expect.any(String));
  const second=await f.integration.dispatch({}, {...l.scope,call_id:'second'},l.ticket,l.runtime);
  expect(second).toMatchObject({status:'unavailable',code:'PRICING_ALREADY_EVALUATED'});
  expect(f.shared.toolCalls).toBe(1);expect(f.shared.rows).toHaveLength(1);
  expect(f.shared.queries.filter(q=>q.text===PUBLIC_LISTING_SQL)).toHaveLength(1);
  expect(JSON.stringify(modelTaskView(f.db.turn.task_snapshot))).not.toMatch(/latitude|longitude|point:|source_refs/);
  const record=f.shared.rows[0].result;
  expect(record.capture_digest).toBe(digest(record.original_capture));
  expect(record.envelope.evidence[0]).toMatchObject({population_provenance_state:'production_unverified'});
  expect(record.original_capture.analysis_input.context.geography.point).toEqual({latitude:'-41.1234567',longitude:'-29.7654321'});
});
test.each(['coordinate','source','membership'])('fresh grounding refuses changed %s without changing Capture', async kind => {
  const {f,admitted:l}=await pointFixture(41.1234567,29.7654321);
  const result=await f.integration.dispatch({}, {...l.scope,call_id:'first'},l.ticket,l.runtime);
  const capture=clone(f.shared.rows[0].result);
  if(kind==='coordinate') {f.h.input.context.geography.point.latitude='41.1234568';seal(f.h.input);}
  if(kind==='source')f.shared.sourceRows[0].price_minor='999';
  if(kind==='membership')f.shared.sourceRows.pop();
  const decision={schema_version:'ai-v3-pricing-decision-v1a',status:'pricing_analysis',insight_ref:result.insight_ref};
  await expect(f.transaction(c=>f.integration.prepare(decision,l.ticket,l.scope,c,l.runtime))).rejects.toThrow();
  expect(f.shared.rows[0].result).toEqual(capture);
  expect(f.shared.toolCalls).toBe(1);
});
