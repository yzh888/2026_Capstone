'use strict';
// Characterization only: lossless String(number) mirrors a possible trusted
// provider input. No production point-to-Pricing adapter exists in this tree.
const {SQL, PUBLIC_LISTING_SQL, clone} = require('./d3b2-fixture');
const {pointFixture} = require('./coordinate-fixture');
const {authoritySchema} = require('../../src/ai-v3/schemas/pricing-evidence.schema');
const {searchProviders} = require('../../src/ai-v3/tools/search-providers');
const {createProviderEvidenceRepository} = require('../../src/ai-v3/repositories/provider-evidence.repository');
const cases = [
  [41.1234567, 29.7654321, true],
  [-41.1234567, -29.7654321, true],
  [41.1234567, 29.765432, true],
  [41.123456, -29.7654321, true],
  [89.9999999, 179.9999999, true],
  [41.123456, 29.765432, true],
  [-41.123456, -29.765432, true],
  [90, 180, true],
  [-90, -180, true],
];

test.each(cases)('signed point (%s,%s) Pricing coordinate schema accepts=%s without precision loss', async (latitude, longitude, schemaCompatible) => {
  const {f, admitted:l, point, ref} = await pointFixture(latitude, longitude);
  const original = clone(f.db.turn.task_snapshot);
  const trusted = await f.authorityProvider.resolve(l.scope, f.client());
  expect(trusted.state.metadata.location).toMatchObject(point);
  expect(trusted.context.geography.point).toEqual({latitude:String(latitude),longitude:String(longitude)});
  expect(authoritySchema.safeParse(trusted).success).toBe(schemaCompatible);
  await f.integration.context(l.ticket, l.scope, l.runtime);
  const result = await f.integration.dispatch({}, {...l.scope,call_id:'precision'}, l.ticket, l.runtime);
  expect(result).toHaveProperty('insight_ref', expect.any(String));
  expect(result.result).toMatchObject({status:'insufficient_data', statistics:null});
  expect(result.result.reasons).toContain('SOURCE_PROVENANCE_UNVERIFIED');
  expect(f.shared.toolCalls).toBe(1); expect(f.shared.rows).toHaveLength(1);
  const decision = {schema_version:'ai-v3-pricing-decision-v1a',status:'pricing_analysis',insight_ref:result.insight_ref};
  await f.transaction(async client => {
    const dto = await f.integration.prepare(decision,l.ticket,l.scope,client,l.runtime);
    await f.integration.beforeSave(dto,l.ticket,l.scope,client,l.runtime);
    expect(dto.pricing.statistics).toBeNull();
  });
  const queries = f.shared.queries.filter(q => q.text === PUBLIC_LISTING_SQL);
  expect(queries).toHaveLength(2); // acquisition and fresh same-client grounding
  expect(queries.every(q => q.values.slice(2,4).join('|') === [String(latitude),String(longitude)].join('|'))).toBe(true);
  const replay = await f.integration.dispatch({}, {...l.scope,call_id:'precision'}, l.ticket, l.runtime);
  expect(replay).toEqual(result);
  expect(f.shared.queries.filter(q => q.text === PUBLIC_LISTING_SQL)).toHaveLength(2);
  expect(f.shared.toolCalls).toBe(1);
  // Exercise real legacy handler and repository SQL binding, with only an
  // injected empty synthetic SQL result; no PostgreSQL or live population claim.
  const base = f.client(), searchCalls = [];
  const client = {query:async(sql,values) => {
    if (typeof sql === 'string' && sql.includes('AS distance_km')) {
      searchCalls.push(values); return {rows:[]};
    }
    return base.query(sql,values);
  }};
  const args = {category_ids:original.category_ids,query_text:null,cursor:null,limit:5};
  const legacy = await searchProviders(args, {state:f.db.turn.task_snapshot, scope:l.scope, turn:f.db.turn,
    client, catalog:f.owned.catalog, locationService:f.owned.locationService,
    providers:createProviderEvidenceRepository(), ledger:{lifetimeCandidates:[]},
    cursorContext:() => ({}), queryHash:'synthetic', fail:code => {throw Error(code);}});
  expect(legacy.empty).toBe(true); expect(searchCalls).toHaveLength(1);
  expect(searchCalls[0].slice(2,4)).toEqual([latitude,longitude]);
  expect(f.db.turn.task_snapshot).toEqual(original);
  expect(f.db.turn.task_snapshot.location_ref).toBe(ref);
  const exact = await f.owned.locationService.resolveReference(ref,l.scope,f.owned.catalog,client);
  expect(exact).toMatchObject(point);
  expect(f.h.input.context.geography.point).toEqual({latitude:String(latitude),longitude:String(longitude)});
});
