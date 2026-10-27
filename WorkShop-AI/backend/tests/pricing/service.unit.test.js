'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {createPricingService,normalizeListingRow}=require('../../src/pricing/pricing.service');
const {createPricingRepository}=require('../../src/pricing/pricing.repository');
const {sourceVersion,outcomeSchema,PricingSourceError}=require('../../src/pricing/source-contract');
const {digest}=require('../../src/pricing/primitives');
const {harness,row,acquisition,fixture,now}=require('./slice-b-helpers');
const {clone,uuid,seal,deepFreeze}=require('./helpers');
function negative(outcome,stage,reason) {
  expect(outcome.kind).toBe('analysis');expect(outcome.result.status).toBe('insufficient_data');
  expect(outcome.result.evaluation_stage).toBe(stage);expect(outcome.result.statistics).toBeNull();
  expect(outcome.result.reasons).toContain(reason);expect(outcomeSchema.safeParse(outcome).success).toBe(true);
}
describe('B service: trusted staged admission and production fail-closed behavior',()=>{
  test.each([
    ['missing',i=>{i.policy={state:'missing'};},'POLICY_NOT_APPROVED'],
    ['unapproved',i=>{i.policy={state:'unapproved',policy_id:'pending'};},'POLICY_NOT_APPROVED'],
    ['expired',i=>{i.policy.value.valid_until=now;},'POLICY_NOT_EFFECTIVE'],
    ['not yet active',i=>{i.policy.value.valid_from='2026-10-21T00:00:00.000Z';},'POLICY_NOT_EFFECTIVE'],
    ['future approval',i=>{i.policy.value.approval.approved_at='2026-10-21T00:00:00.000Z';},'POLICY_NOT_EFFECTIVE'],
    ['wrong environment',i=>{i.policy.value.environment='production';},'POLICY_ENVIRONMENT_MISMATCH'],
    ['wrong population',i=>{i.policy.value.source_population='marketplace_public_listings';},'POLICY_ENVIRONMENT_MISMATCH'],
    ['wrong approval',i=>{i.policy.value.approval.kind='backend_product_approved';},'POLICY_ENVIRONMENT_MISMATCH'],
    ['sample cap',i=>{i.policy.value.min_sample_count=257;},'POLICY_EXCEEDS_RESOURCE_LIMIT'],
    ['provider cap',i=>{i.policy.value.min_provider_count=257;},'POLICY_EXCEEDS_RESOURCE_LIMIT'],
  ])('%s policy prevents acquisition and preserves unknown counts',async(_name,mutate,reason)=>{
    const h=harness();mutate(h.input);seal(h.input);const out=await h.run();negative(out,'policy',reason);
    expect(h.repository.readCohort).not.toHaveBeenCalled();expect(out.result.accounting.sample_count).toBeNull();
    expect(out.private_manifest.kind).toBe('assessment_only');expect(out.private_manifest.leaves).toEqual([]);
  });
  test.each([
    ['comparison',i=>{i.context.comparison=null;},'COMPARISON_CONTEXT_UNVERIFIED'],
    ['category',i=>{i.context.comparison.category_id=uuid(9);},'COMPARISON_CONTEXT_UNVERIFIED'],
    ['binding',i=>{i.context.comparison.binding_kind='trusted_structured_selection';},'COMPARISON_CONTEXT_UNVERIFIED'],
    ['ambiguous categories',i=>{i.context.categories.push({id:uuid(2),label:'Second fixture',source_version:digest('second')});},'AMBIGUOUS_SERVICE_CONTEXT'],
    ['geography',i=>{i.context.geography=null;},'GEOGRAPHIC_CONTEXT_UNRESOLVED'],
    ['point',i=>{i.context.geography.point=null;},'GEOGRAPHIC_CONTEXT_UNRESOLVED'],
    ['precision',i=>{i.context.geography.summary.input_precision=null;},'GEOGRAPHIC_CONTEXT_UNRESOLVED'],
    ['currency',i=>{i.context.comparison.currency.code='ZZZ';},'UNSUPPORTED_CURRENCY'],
    ['exponent',i=>{i.context.comparison.currency.fraction_digits=3;},'UNSUPPORTED_CURRENCY'],
    ['starting basis',i=>{i.context.comparison.basis.price_kind='starting';},'UNSUPPORTED_PRICING_BASIS'],
  ])('unresolved %s prevents acquisition',async(_name,mutate,reason)=>{
    const h=harness();mutate(h.input);seal(h.input);negative(await h.run(),'context',reason);
    expect(h.repository.readCohort).not.toHaveBeenCalled();
  });
  test('production missing policy is a successful negative assessment without a source read',async()=>{
    const h=harness({production:true});h.input.policy={state:'missing'};
    const out=await h.run();negative(out,'policy','POLICY_NOT_APPROVED');expect(h.repository.readCohort).not.toHaveBeenCalled();
    expect(out.result.accounting.counts_state).toBe('not_evaluated');expect(out.result.data_source.population).toBe('marketplace_public_listings');
  });
  test('real-schema mock rows with mock approval remain provenance/unit/scope/freshness insufficient',async()=>{
    const h=harness({production:true});const out=await h.run();negative(out,'cohort','SOURCE_PROVENANCE_UNVERIFIED');
    expect(out.result.reasons).toEqual(expect.arrayContaining(['UNRESOLVED_COMPARABILITY','UNKNOWN_PRICE_FRESHNESS']));
    expect(out.result.accounting).toMatchObject({candidate_count:3,sample_count:0,excluded_count:3,counts_state:'exact'});
    expect(out.result.freshness.oldest_price_verified_at).toBeNull();expect(out.private_manifest.source_population_attestation).toBeNull();
    expect(h.syntheticMetadataProvider.resolve).not.toHaveBeenCalled();
  });
  test('actual repository and service compose on the supplied mock client without side effects',async()=>{
    const h=harness({production:true});h.dependencies.repository=createPricingRepository({clock:()=>now});
    h.client.query.mockResolvedValue({rows:[row(),row(1),row(2)]});
    const out=await h.run();negative(out,'cohort','SOURCE_PROVENANCE_UNVERIFIED');expect(h.client.query).toHaveBeenCalledTimes(1);
  });
  test('production rejects every supplied synthetic enrichment provider at composition',()=>{
    const h=harness({production:true});h.dependencies.syntheticMetadataProvider=h.syntheticMetadataProvider;
    expect(()=>createPricingService(h.dependencies)).toThrow(TypeError);
  });
  test.each(['environment','clock','contextProvider','policyRegistry','repository'])(
    'no guessed %s dependency',field=>{
      const h=harness();delete h.dependencies[field];expect(()=>createPricingService(h.dependencies)).toThrow(TypeError);
    });
  test('production repository cannot be selected as a synthetic source',()=>{
    const h=harness();h.dependencies.repository=createPricingRepository({clock:()=>now});
    expect(()=>createPricingService(h.dependencies)).toThrow(TypeError);
  });
  test('synthetic context in a production service is sanitized invalid, never relabelled',async()=>{
    const h=harness({production:true});h.contextProvider.resolve.mockResolvedValue(fixture().context);
    expect((await h.run()).result.code).toBe('PRICING_SOURCE_INVALID');expect(h.repository.readCohort).not.toHaveBeenCalled();
  });
  test('test-only policy cannot satisfy a production lookup',async()=>{
    const h=harness({production:true});h.policyRegistry.lookup.mockResolvedValue(fixture().policy);
    negative(await h.run(),'policy','POLICY_ENVIRONMENT_MISMATCH');expect(h.repository.readCohort).not.toHaveBeenCalled();
  });
  test('binding cannot carry public policy/price assertions',async()=>{
    const h=harness();expect((await h.run({binding_ref:h.input.context.context_hash,policy:h.input.policy})).result.code).toBe('PRICING_SOURCE_INVALID');
    expect(h.contextProvider.resolve).not.toHaveBeenCalled();
  });
});

describe('B service: explicitly synthetic normalization and coherent source commitments',()=>{
  test('synthetic-only positive delegates exact provider-balanced statistics',async()=>{
    const h=harness();const out=await h.run();expect(out.kind).toBe('analysis');expect(out.result.status).toBe('ok');
    expect(out.result.statistics.median.rounded_minor).toBe('200');
    expect(out.result.statistics.reference_interval.lower.rounded_minor).toBe('150');
    expect(out.result.statistics.reference_interval.upper.rounded_minor).toBe('250');
    expect(out.result.limitations).toContain('SYNTHETIC_DEMONSTRATION_ONLY');
    expect(out.result.data_source.population).toBe('synthetic_fixture');expect(out.private_manifest.leaves).toHaveLength(3);
  });
  test('missing fixture metadata is explicit NULL and cannot generate a current range',async()=>{
    const h=harness({metadata:false}),out=await h.run();negative(out,'cohort','UNRESOLVED_COMPARABILITY');
    const input=fixture(),normalized=normalizeListingRow(row(),input.context,input.policy,now);
    expect(normalized.observation).toMatchObject({basis:null,scope:null,provenance:{metadata_binding:null,price_verified_at:null,verified_value_digest:null}});
  });
  test.each(['price_verified_at','verified_value_digest','metadata_binding','basis','scope'])(
    'missing %s never replaced by row/retrieval values',async field=>{
      const h=harness(),resolve=h.syntheticMetadataProvider.resolve.getMockImplementation();
      h.syntheticMetadataProvider.resolve.mockImplementation(async request=>({...await resolve(request),[field]:null}));
      const out=await h.run();expect(out.result.status).toBe('insufficient_data');expect(out.result.statistics).toBeNull();
    });
  test.each(['2026-10-18T00:00:00.000Z','2026-10-19T00:00:00.000Z','2026-10-20T00:00:01.000Z'])(
    'stale/boundary/future fixture attestation %s is not current',async price_verified_at=>{
      const h=harness(),resolve=h.syntheticMetadataProvider.resolve.getMockImplementation();
      h.syntheticMetadataProvider.resolve.mockImplementation(async request=>({...await resolve(request),price_verified_at}));
      const out=await h.run();expect(out.result.status).toBe('insufficient_data');expect(out.result.statistics).toBeNull();
    });
  test('wrong attested value is missing freshness, not accepted',async()=>{
    const h=harness(),resolve=h.syntheticMetadataProvider.resolve.getMockImplementation();
    h.syntheticMetadataProvider.resolve.mockImplementation(async request=>({...await resolve(request),verified_value_digest:digest('wrong')}));
    negative(await h.run(),'cohort','UNKNOWN_PRICE_FRESHNESS');
  });
  test('synthetic metadata must bind current source and population',async()=>{
    const h=harness(),resolve=h.syntheticMetadataProvider.resolve.getMockImplementation();
    h.syntheticMetadataProvider.resolve.mockImplementation(async request=>({...await resolve(request),source_record_version:digest('wrong')}));
    expect((await h.run()).result.code).toBe('PRICING_SOURCE_INVALID');
  });
  test.each(['-1','9223372036854775808','1.25','1e3','01'])('invalid raw amount %s is explicitly rejected, not zero',async amount=>{
    const rows=[row(),row(1),row(2)];rows[0].price_minor=amount;
    const out=await harness({rows}).run();expect(out.result.status).toBe('insufficient_data');expect(out.result.accounting.sample_count).toBe(2);
  });
  test('maximum BIGINT survives complete service without a Number conversion',async()=>{
    const rows=[row(),row(1),row(2)];rows.forEach(r=>{r.price_minor='9223372036854775807';});
    expect((await harness({rows}).run()).result.statistics.median.rounded_minor).toBe('9223372036854775807');
  });
  test('complete-empty has exact zero counts and distinct queried receipt',async()=>{
    const out=await harness({rows:[]}).run();negative(out,'cohort','NO_COMPARABLE_SAMPLES');
    expect(out.result.accounting.sample_count).toBe(0);expect(out.private_manifest.kind).toBe('complete_cohort');
    expect(out.private_manifest.query_identity).not.toBeNull();
  });
  test('257th service means incomplete null counts and zero statistics',async()=>{
    const h=harness({rows:Array.from({length:257},(_,i)=>row(i))});const out=await h.run();negative(out,'cohort','COHORT_TRUNCATED');
    expect(out.result.accounting.sample_count).toBeNull();expect(out.private_manifest.leaves).toHaveLength(256);
    expect(out.private_manifest.has_more).toBe(true);expect(out.private_manifest.kind).toBe('truncated_prefix');
  });
  test('256 services is complete; duplicate areas/services never inflate sample accounting',async()=>{
    const h=harness({rows:Array.from({length:256},(_,i)=>row(i))});const out=await h.run();
    expect(out.result.status).toBe('ok');expect(out.result.accounting.sample_count).toBe(256);
    const r=row();r.areas.push({...r.areas[0],id:uuid(999)});
    const smaller=await harness({rows:[r,clone(r),row(1),row(2)]}).run();expect(smaller.result.accounting.sample_count).toBe(3);
  });
  test('leaves bind source values, eligibility revisions, areas and membership, not read time',async()=>{
    const h=harness(),first=await h.run();h.dependencies.clock=()=> '2026-10-20T00:00:01.000Z';
    const second=await h.run();expect(second.private_manifest.leaves).toEqual(first.private_manifest.leaves);
    expect(second.private_manifest.membership_digest).toBe(first.private_manifest.membership_digest);
    expect(second.private_manifest.source_acquired_at).not.toBe(first.private_manifest.source_acquired_at);
    const changed=row();changed.areas[0].radius_km='11.00';
    expect((await harness({rows:[changed,row(1),row(2)]}).run()).private_manifest.membership_digest).not.toBe(first.private_manifest.membership_digest);
    expect((await harness({rows:[row(),row(1),row(2),row(3)]}).run()).private_manifest.membership_digest).not.toBe(first.private_manifest.membership_digest);
    expect(sourceVersion({...row(),service_revision:'2026-10-19T12:00:00.000001Z'})).not.toBe(sourceVersion(row()));
  });
  test('source input is not mutated and result excludes internal rows/points',async()=>{
    const raw=deepFreeze(acquisition()),h=harness();h.repository.readCohort.mockResolvedValue(raw);
    const out=await h.run();expect(out.result.status).toBe('ok');
    expect(JSON.stringify(out.result)).not.toMatch(/service_id|provider_id|latitude|longitude|binding_ref|approval/);
  });
  test('sentinel value changes alter snapshot commitment even with the same retained prefix',async()=>{
    const rows=Array.from({length:257},(_,i)=>row(i)),h=harness({rows});const first=await h.run();
    rows[256].price_minor='999';const second=await h.run();
    expect(second.private_manifest.leaves).toEqual(first.private_manifest.leaves);
    expect(second.private_manifest.source_snapshot_digest).not.toBe(first.private_manifest.source_snapshot_digest);
  });
  test.each([
    receipt=>{receipt.has_more=true;},receipt=>{receipt.leaves.reverse();},
    receipt=>{receipt.query_identity=digest('wrong');},receipt=>{receipt.membership_digest=digest('wrong');},
  ])('strict acquisition receipt rejects inconsistent commitments (%#)',async mutate=>{
    const out=await harness().run();mutate(out.private_manifest);expect(outcomeSchema.safeParse(out).success).toBe(false);
  });
});

describe('B service: malformed source, infrastructure, deadlines and import isolation',()=>{
  test.each([null,{},[],{rows:[]},acquisition([{...row(),price_minor:100}]),
    {...acquisition(),source_kind:'marketplace_schema'},acquisition([{...row(),basis:{price_kind:'fixed'}}])])(
    'malformed/untrusted repository output is unavailable (%#)',async raw=>{
      const h=harness();h.repository.readCohort.mockResolvedValue(raw);const out=await h.run();
      expect(out.kind).toBe('unavailable');expect(out.result.code).toBe('PRICING_SOURCE_INVALID');
      expect(out.result.accounting).toBeNull();expect(out.result.statistics).toBeNull();
    });
  test('programmer/analyzer input errors do not become empty/no-match results',async()=>{
    const h=harness();h.input.policy.value.max_price_age_seconds=Number.MAX_SAFE_INTEGER;seal(h.input);
    const out=await h.run();expect(out.kind).toBe('unavailable');expect(out.result.code).toBe('PRICING_SOURCE_INVALID');
    expect(h.repository.readCohort).not.toHaveBeenCalled();
  });
  test.each(['contextProvider','policyRegistry','repository'])('%s infrastructure exception is sanitized without retry',async dependency=>{
    const h=harness(),method=dependency==='contextProvider'?'resolve':dependency==='policyRegistry'?'lookup':'readCohort';
    h[dependency][method].mockRejectedValue(new Error('SECRET SQL credential payload'));
    const out=await h.run();expect(out.kind).toBe('unavailable');expect(out.result.code).toBe('PRICING_SOURCE_UNAVAILABLE');
    expect(JSON.stringify(out)).not.toMatch(/SECRET|credential|SQL|payload/);expect(h[dependency][method]).toHaveBeenCalledTimes(1);
  });
  test('resource failure preserves typed unavailable and never releases prefix',async()=>{
    const h=harness();h.repository.readCohort.mockRejectedValue(new PricingSourceError('PRICING_RESOURCE_LIMIT'));
    expect((await h.run()).result.code).toBe('PRICING_RESOURCE_LIMIT');
  });
  test('deadline/cancellation before lookup and during acquisition cannot return late evidence',async()=>{
    const h=harness();h.runtime.deadline_at=now;expect((await h.run()).result.code).toBe('PRICING_TIMEOUT');
    expect(h.contextProvider.resolve).not.toHaveBeenCalled();
    const active=harness(),controller=new AbortController();active.runtime.signal=controller.signal;
    active.repository.readCohort.mockImplementation(()=>new Promise(()=>{}));
    const pending=active.run();await new Promise(resolve=>setImmediate(resolve));controller.abort();
    expect((await pending).result.code).toBe('PRICING_TIMEOUT');expect(active.repository.readCohort).toHaveBeenCalledTimes(1);
  });
  test('nonresolving injected dependency is bounded by finite technical timeout',async()=>{
    jest.useFakeTimers();try{
      const h=harness();h.contextProvider.resolve.mockImplementation(()=>new Promise(()=>{}));const pending=h.run();
      await jest.advanceTimersByTimeAsync(5000);expect((await pending).result.code).toBe('PRICING_TIMEOUT');
    }finally{jest.useRealTimers();}
  });
  test('production source has no stats implementation or runtime/paid/DB imports',()=>{
    const root=path.resolve(__dirname,'../../src/pricing');
    const expected={'pricing.service.js':['./analysis','./schemas','./primitives','./source-contract'],
      'pricing.repository.js':['../utils/active-category-sql','./schemas','./source-contract'],
      '../utils/active-category-sql.js':[],
      'source-contract.js':['zod','./schemas','./primitives']};
    for(const [name,imports] of Object.entries(expected)){
      const source=fs.readFileSync(path.join(root,name),'utf8');
      expect([...source.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map(m=>m[1])).toEqual(imports);
      expect(source).not.toMatch(/\bfetch\s*\(|\bimport\s*\(|process\.env|Date\.now|Math\.random|\b(?:connect|listen|writeFile)\s*\(/);
      expect(source).not.toMatch(/Number\s*\([^)]*(?:price_minor|amount_minor)|parseFloat|toFixed/);
    }
    const service=fs.readFileSync(path.join(root,'pricing.service.js'),'utf8');
    expect(service).toContain('analyzeComparablePrices({');expect(service).not.toMatch(/\b(?:median|quantile|roundHalfEven)\s*\(/);
  });
  test('fresh import under denied external modules/network/fs writes succeeds',()=>{
    const root=path.resolve(__dirname,'../../src/pricing'),zodRoot=path.dirname(require.resolve('zod/package.json'));
    const script=`const Module=require('node:module'),fs=require('node:fs'),path=require('node:path');
      const root=process.argv[1],zod=process.argv[2],load=Module._load,resolve=Module._resolveFilename;
      const allowed=new Set(['../utils/active-category-sql.js','analysis.js','schemas.js','primitives.js','source-contract.js','pricing.service.js','pricing.repository.js'].map(n=>path.join(root,n)));
      Module._load=function(request,parent,isMain){const file=resolve.call(this,request,parent,isMain);
        if(file!=='node:crypto'&&!allowed.has(file)&&!file.startsWith(zod+path.sep))throw Error('Forbidden module');return load.apply(this,arguments);};
      let calls=0;const deny=()=>{calls++;throw Error('Forbidden side effect');};global.fetch=deny;
      for(const m of ['writeFileSync','appendFileSync','mkdirSync','unlinkSync','renameSync','createWriteStream'])fs[m]=deny;
      require(path.join(root,'pricing.service.js'));require(path.join(root,'pricing.repository.js'));
      process.stdout.write(JSON.stringify({calls}));`;
    const child=spawnSync(process.execPath,['-e',script,root,zodRoot],{encoding:'utf8',env:{NODE_PATH:path.dirname(zodRoot)},timeout:20000});
    expect(child.error).toBeUndefined();expect(child.stderr).toBe('');expect(child.status).toBe(0);expect(JSON.parse(child.stdout).calls).toBe(0);
  });
});
