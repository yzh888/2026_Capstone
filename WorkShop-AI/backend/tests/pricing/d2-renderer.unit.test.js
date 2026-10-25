'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {setup}=require('./d2-fixture');
const {row}=require('./slice-b-helpers');
const {clone,uuid}=require('./helpers');
const {createPricingResponseMapper,pricingPublicResponseSchema}=require('../../src/ai-v3/services/pricing-response-mapper');
const {pricingDecisionSchema,verifiedPricingSchema}=require('../../src/ai-v3/schemas/pricing-decision.schema');
const {createPricingFinalization}=require('../../src/ai-v3/services/pricing-finalization.service');
const {publicResponseSchema}=require('../../src/ai-v3/schemas/public-response.schema');
const {decisionSchema}=require('../../src/ai-v3/schemas/decision.schema');
const {registry}=require('../../src/ai-v3/tools/registry');
const {formatMinor}=require('../../src/pricing/primitives');

describe('D2 reference-only decision and verified deterministic public projection',()=>{
  test.each(['price_minor','currency','median','q1','q3','explanation','quote_id','provider_id','recommendations','message'])('model-authored %s is rejected',async field=>{
    const f=await setup();const input={...f.decision,[field]:'invented 999'};
    expect(pricingDecisionSchema.safeParse(input).success).toBe(false);await expect(f.prepare(input)).rejects.toBeDefined();
    expect(f.syntheticRepository.readCohort).not.toHaveBeenCalled();
  });
  test('canonical reference-only decision has exact required version/status/UUID',async()=>{
    const f=await setup();expect(pricingDecisionSchema.parse(f.decision)).toEqual(f.decision);
    for(const input of [{status:'pricing_analysis',insight_ref:f.decision.insight_ref},{...f.decision,status:'recommendations'},
      {...f.decision,schema_version:'future'},{...f.decision,insight_ref:'invented'}])expect(pricingDecisionSchema.safeParse(input).success).toBe(false);
  });
  test('positive synthetic response is deterministic, frozen and exactly versioned',async()=>{
    const f=await setup(),out=await f.prepare();
    expect(out.message).toBe('Synthetic demonstration only. Comparable published listing reference: provider-balanced median TRY 2.00 for 1 job, with an empirical middle-half provider interval of TRY 1.50–TRY 2.50. Based on 3 listings from 3 provider profiles serving the confirmed location. This is not a final job quote or a paid-market average.');
    expect(out.pricing.statistics).toEqual({median_minor:'200',lower_minor:'150',upper_minor:'250',interval_label:'empirical middle-half provider interval'});
    expect(out.metadata.schema_version).toBe('ai-v3-pricing-response-v1a');
    expect(out.pricing.schema_version).toBe('pricing-insight-public-v1a');
    expect(out.metadata.validated_at).toBe('2026-10-20T00:00:01.000Z');expect(out.pricing.computed_at).toBe(f.envelope.observed_at);
    expect(out.pricing.expires_at).toBe(f.envelope.expires_at);expect(Object.isFrozen(out)).toBe(true);
    expect(out.pricing.context).toEqual(f.envelope.data.result.context);expect(pricingPublicResponseSchema.safeParse(out).success).toBe(true);
    expect(out.pricing.limitations).toContainEqual({code:'NOT_PAID_MARKET_DATA',message:'These are published offers, not observed paid job prices.'});
  });
  test.each([{code:'JPY',fraction_digits:0,text:'JPY 200'},{code:'AUD',fraction_digits:2,text:'AUD 2.00'},
    {code:'KWD',fraction_digits:3,text:'KWD 0.200'}])('verified %s formatting uses approved currency exponent',async currency=>{
    const f=await setup({rows:[0,1,2].map(i=>({...row(i),currency:currency.code})),
      mutateContext:c=>{c.comparison.currency={code:currency.code,fraction_digits:currency.fraction_digits,registry_version:'fixture-currencies-v1'};}});
    const out=await f.prepare();expect(out.pricing.outcome).toBe('ok');expect(out.message).toContain('median '+currency.text+' for 1 job');
  });
  test('maximum BIGINT formatted money never passes through Number',async()=>{
    const f=await setup({rows:[0,1,2].map(i=>({...row(i),price_minor:'9223372036854775807'}))});
    const out=await f.prepare();expect(out.pricing.statistics.median_minor).toBe('9223372036854775807');
    expect(out.message).toContain('TRY 92233720368547758.07');
    expect(formatMinor('9223372036854775807',6)).toBe('9223372036854.775807');
  });
  test('quantity and exact inclusions are retained without rescaling or scope widening',async()=>{
    const f=await setup({mutateContext:c=>{c.comparison.basis={price_kind:'rate',unit:'hour',quantity:'2'};}});
    const out=await f.prepare();expect(out.message).toContain('TRY 2.00 for 2 hour');
    expect(out.pricing.context.comparison.scope).toEqual(f.envelope.data.result.context.comparison.scope);
  });
  test('r2 unverified production response is strictly negative with approved explanation',async()=>{
    const f=await setup({r2:true,production:true}),out=await f.prepare();
    expect(out.pricing.statistics).toBeNull();expect(out.next_action).toBe('manual_search');
    expect(out.message).toBe('Genuine marketplace listing provenance could not be verified. No numerical price range is available.');
    expect(out.pricing.data_source.population).toBe('marketplace_public_listings');expect(out.message).not.toMatch(/TRY|\d|no providers|confidence|fair.price/);
    expect(pricingPublicResponseSchema.safeParse(out).success).toBe(true);
  });
  test('policy negative gives no sampled-market claim or fallback money',async()=>{
    const f=await setup({r2:true,production:true,policyState:{state:'missing'}}),out=await f.prepare();
    expect(out.message).toBe('An approved listing-comparison policy is not available, so no price reference has been calculated. No numerical price range is available.');
    expect(out.pricing.statistics).toBeNull();expect(out.pricing.accounting.sample_count).toBeNull();expect(f.sourceQueries()).toHaveLength(0);
  });
  test('context-only negative is preserved without a fresh cohort query',async()=>{
    const f=await setup({mutateContext:c=>{c.comparison=null;}}),out=await f.prepare();
    expect(out.pricing.reasons).toEqual(['COMPARISON_CONTEXT_UNVERIFIED']);expect(out.pricing.statistics).toBeNull();
    expect(f.syntheticRepository.readCohort).not.toHaveBeenCalled();
  });
  test('renderer cannot accept parsed/serialized/forged ticket instead of a service-issued result',async()=>{
    const f=await setup(),ticket=await f.validate(),mapper=createPricingResponseMapper(f.deps);
    expect(verifiedPricingSchema.safeParse(ticket).success).toBe(true);
    for(const fake of [clone(ticket),verifiedPricingSchema.parse(ticket),f.envelope.data.result])expect(()=>mapper.render(fake,f.scope,f.client)).toThrow();
    expect(()=>mapper.render(ticket,{...f.scope,user_id:uuid(99)},f.client)).toThrow();
    expect(()=>mapper.render(ticket,f.scope,{query:jest.fn()})).toThrow();
  });
  test('renderable result expires without refreshing original expiry',async()=>{
    const f=await setup(),ticket=await f.validate();f.setTime(ticket.result.expires_at);
    expect(()=>createPricingResponseMapper(f.deps).render(ticket,f.scope,f.client)).toThrow(expect.objectContaining({code:'PRICING_EVIDENCE_EXPIRED'}));
  });
  test('cancellation between verification and rendering invalidates ticket',async()=>{
    const f=await setup(),ticket=await f.validate();f.controller.abort();
    expect(()=>createPricingResponseMapper(f.deps).render(ticket,f.scope,f.client)).toThrow(expect.objectContaining({code:'PRICING_TIMEOUT'}));
  });
  test.each(['message','statistic','limitation','raw_fields','production_positive','selector'])('strict public response rejects %s forgery',async attack=>{
    const f=await setup(),out=clone(await f.prepare());
    if(attack==='message')out.message='Market average is 999.';
    if(attack==='statistic')out.pricing.statistics.median_minor='201';
    if(attack==='limitation')out.pricing.limitations[0].message='Verified fair market price';
    if(attack==='raw_fields')out.pricing.manifest={rows:[]};
    if(attack==='production_positive')out.pricing.data_source.population='marketplace_public_listings';
    if(attack==='selector')out.insight_ref=f.decision.insight_ref;
    expect(pricingPublicResponseSchema.safeParse(out).success).toBe(false);
  });
  test('no private source/owner IDs, hashes, coordinates or selectors appear publicly',async()=>{
    const f=await setup({r2:true}),out=await f.prepare(),wire=JSON.stringify(out);
    expect(wire).not.toMatch(/insight_ref|manifest|receipt|source_snapshot|membership_digest|owner_scope|user_id|conversation_id|turn_id|provider_id|service_id|latitude|longitude|location_ref|policy_digest|evidence_version/);
    for(const id of [f.scope.user_id,f.scope.turn_id,f.scope.conversation_id,f.eventId,f.decision.insight_ref])expect(wire).not.toContain(id);
    expect(Buffer.byteLength(wire)).toBeLessThanOrEqual(16000);expect(out.pricing.context.categories[0].id).toBe(uuid(1));
  });
  test('ready DTO belongs to separate pricing contract and does not alter legacy contracts',async()=>{
    const f=await setup(),out=await f.prepare();expect(publicResponseSchema.safeParse(out).success).toBe(false);
    expect(decisionSchema.safeParse(f.decision).success).toBe(false);expect(Object.keys(registry)).toHaveLength(6);
  });
  test('mock caller owns transaction; no D2 persistence or transaction operations occur',async()=>{
    const f=await setup({r2:true,production:true});
    const inCallerTransaction=jest.fn(async work=>work(f.client));
    const out=await inCallerTransaction(client=>f.finalization.prepare(f.decision,f.scope,client,f.runtime));
    expect(out.status).toBe('pricing_analysis');expect(inCallerTransaction).toHaveBeenCalledTimes(1);
    for(const [sql]of f.client.query.mock.calls){
      const text=typeof sql==='string'?sql:sql.text;
      expect(text).not.toMatch(/\b(?:BEGIN|COMMIT|ROLLBACK|INSERT INTO|UPDATE (?!OF\b)|DELETE FROM|ALTER TABLE|CREATE TABLE|SET TRANSACTION)\b/i);
      expect(text).not.toMatch(/FOR UPDATE OF (?:s|p|u)\b/i);
    }
    expect(f.sourceQueries()).toHaveLength(1);
  });
  test('default coordinator cannot expose a public result',async()=>{
    const f=await setup();await expect(createPricingFinalization({...f.deps,mode:undefined}).prepare(f.decision,f.scope,f.client,f.runtime))
      .rejects.toMatchObject({code:'PRICING_EVIDENCE_DISABLED'});
  });
  test('D2 production source has no app, Frontend, pool, SDK, transaction manager or persistence import',()=>{
    const root=path.resolve(__dirname,'../../src/ai-v3');
    for(const file of ['schemas/pricing-decision.schema.js','services/pricing-grounding.service.js',
      'services/pricing-response-mapper.js','services/pricing-finalization.service.js']){
      const source=fs.readFileSync(path.join(root,file),'utf8');
      expect(source).not.toMatch(/require\(['"][^'"]*(?:config\/database|openai|stripe|frontend|app\.js|index\.js|conversation\.service|message\.repository)/);
      expect(source).not.toMatch(/require\(['"](?:[^'"]*\/)?response-mapper['"]/);
      expect(source).not.toMatch(/process\.env|Date\.now|\b(?:fetch|connect|listen|insertAssistant|commitState|saveWorking)\s*\(/);
      expect(source).not.toMatch(/\b(?:BEGIN|COMMIT|ROLLBACK|INSERT INTO|UPDATE ai_|DELETE FROM|SET TRANSACTION)\b/);
    }
  });
});
