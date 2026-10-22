'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const schemas = require('../../src/pricing/schemas');
const { analyzeComparablePrices, formatMinor } = require('../../src/pricing/analysis');
const primitives = require('../../src/pricing/primitives');
const { base, seal, noBatch, clone, objectPaths, at, uuid } = require('./helpers');

describe('A01/A13: strict scalar and nested contracts', () => {
  test.each(['0','1','9007199254740993','9223372036854775807'])('canonical Minor %s',value=>{
    expect(schemas.minorSchema.parse(value)).toBe(value);
  });
  test.each(['9223372036854775808','-1','1.0','1e3',' 1','1 ','01','00','+1','',null,undefined,0,1,NaN,Infinity,1n])(
    'rejects noncanonical/overflow money %s', value=>expect(schemas.minorSchema.safeParse(value).success).toBe(false));
  test.each(['2026-02-30T00:00:00.000Z','2026-10-20T00:00:00Z','2026-10-20T00:00:00.000+00:00','2026-10-20','not-a-date'])(
    'rejects noncanonical/unreal timestamp %s',value=>expect(schemas.instantSchema.safeParse(value).success).toBe(false));
  test.each(['0','0.0','01','1.0','1e2','-1','1000000000','0.0000001'])('invalid quantity %s',quantity=>{
    expect(schemas.basisSchema.safeParse({price_kind:'rate',unit:'hour',quantity}).success).toBe(false);
  });
  test.each(['1','1.25','0.000001','999999999.999999'])('valid exact quantity %s',quantity=>{
    expect(schemas.basisSchema.parse({price_kind:'rate',unit:'hour',quantity}).quantity).toBe(quantity);
  });
  test.each(objectPaths(base()).map(p=>[p.join('.')||'<root>',p]))('unknown input key at %s is rejected',(_label,p)=>{
    const input=base();at(input,p).unexpected_field='never permitted';
    expect(()=>analyzeComparablePrices(input)).toThrow(schemas.PricingInputValidationError);
  });
  test.each(objectPaths(analyzeComparablePrices(base())).map(p=>[p.join('.')||'<root>',p]))('unknown output key at %s is rejected',(_label,p)=>{
    const output=analyzeComparablePrices(base());at(output,p).unexpected_field='never permitted';
    expect(schemas.analysisResultSchema.safeParse(output).success).toBe(false);
  });
  test.each([null,undefined,{},[],true,'{}',123])('malformed top-level input %s is a typed programming error',value=>{
    expect(()=>analyzeComparablePrices(value)).toThrow(schemas.PricingInputValidationError);
  });
  test.each(['quote_id','provider_quotation','deviation','budget_minor','source_kind','user_id'])('V1a does not accept %s',field=>{
    const input=base();input[field]='forbidden';
    expect(()=>analyzeComparablePrices(input)).toThrow(schemas.PricingInputValidationError);
  });
  test.each(['provider_quote','agreed_booking','settled_payment'])('no %s observation basis',basis=>{
    const input=base();input.batch.candidates[0].observation.provenance.basis=basis;
    expect(()=>analyzeComparablePrices(input)).toThrow(schemas.PricingInputValidationError);
  });
  test.each([
    input=>{input.schema_version='pricing-analysis-input-v2';},
    input=>{input.context.requested_statistic='market_average';},
    input=>{input.context.verified_only='false';},
    input=>{input.context.geography.authority_revision=1.5;},
    input=>{input.policy.value.min_sample_count=3.5;},
    input=>{input.policy.value.private_aggregation='enabled';},
    input=>{input.batch.candidates[0].observation.provenance.population='real_market';},
    input=>{delete input.context.comparison.scope;},
    input=>{input.batch.candidates[0].observation.amount_minor=null;},
  ])('rejects wrong literal/type/required-nullability without a fake success (%#)', mutate=>{
    const input=base();mutate(input);
    expect(()=>analyzeComparablePrices(input)).toThrow(schemas.PricingInputValidationError);
  });
  test('context and policy hashes bind exact standalone contract contents',()=>{
    const input=base();input.context.comparison.scope.label='Changed fixture scope';
    expect(()=>analyzeComparablePrices(input)).toThrow(schemas.PricingInputValidationError);
    const other=base();other.policy.value.min_provider_count=2;
    expect(()=>analyzeComparablePrices(other)).toThrow(schemas.PricingInputValidationError);
  });
  test.each(['-0','-0.0','41.000000','91','0.0000001'])('rejects malformed latitude %s',latitude=>{
    const input=base();input.context.geography.point.latitude=latitude;
    expect(schemas.analysisInputSchema.safeParse(input).success).toBe(false);
  });
  test('unsorted/duplicate area IDs are not silently normalized into proofs',()=>{
    const input=base();input.batch.candidates[0].observation.coverage.matching_area_ids=[uuid(4),uuid(3)];
    expect(()=>analyzeComparablePrices(input)).toThrow(schemas.PricingInputValidationError);
    input.batch.candidates[0].observation.coverage.matching_area_ids=[uuid(3),uuid(3)];
    expect(()=>analyzeComparablePrices(input)).toThrow(schemas.PricingInputValidationError);
  });
  test('incomplete or oversized input is not silently treated as a complete cohort',()=>{
    const input=base();input.batch.has_more=true;
    expect(()=>analyzeComparablePrices(input)).toThrow(schemas.PricingInputValidationError);
    const truncated=base();truncated.batch.state='truncated';truncated.batch.has_more=true;
    expect(()=>analyzeComparablePrices(truncated)).toThrow(schemas.PricingInputValidationError);
    const oversized=base();oversized.batch.candidates=Array(257).fill(oversized.batch.candidates[0]);
    expect(()=>analyzeComparablePrices(oversized)).toThrow(schemas.PricingInputValidationError);
  });
  test('future overall source acquisition and unrepresentable duration are programming/source errors',()=>{
    const input=base();input.batch.acquired_at='2026-10-20T00:00:01.000Z';
    expect(()=>analyzeComparablePrices(input)).toThrow(schemas.PricingInputValidationError);
    const huge=base();huge.policy.value.max_price_age_seconds=Number.MAX_SAFE_INTEGER;
    expect(()=>analyzeComparablePrices(seal(huge))).toThrow(schemas.PricingInputValidationError);
  });
});

describe('A04/A12/A13: strict rational and status-dependent output',()=>{
  test.each([
    {numerator:'0',denominator:'2'},
    {numerator:'2',denominator:'2'},
    {numerator:'-1',denominator:'2'},
    {numerator:'1',denominator:'0'},
    {numerator:'1',denominator:'9'},
    {numerator:'01',denominator:'2'},
    {numerator:'9223372036854775808',denominator:'1'},
    {numerator:1,denominator:'2'},
  ])('invalid exact amount %# cannot masquerade as a valid result',value=>{
    expect(schemas.exactMinorSchema.safeParse(value).success).toBe(false);
  });
  test('big reduced numerator is valid without a safe-Number restriction',()=>{
    expect(schemas.exactMinorSchema.parse({numerator:'18446744073709551613',denominator:'2'}))
      .toEqual({numerator:'18446744073709551613',denominator:'2'});
  });
  test.each([
    v=>{v.statistics=null;},
    v=>{v.reasons=['NO_COMPARABLE_SAMPLES'];},
    v=>{v.evaluation_stage='cohort';},
    v=>{v.accounting.independent_provider_count=4;},
    v=>{v.accounting.candidate_count=99;},
    v=>{v.policy_digest=null;},
    v=>{v.expires_at=v.computed_at;},
    v=>{v.freshness.newest_price_verified_at='2026-10-21T00:00:00.000Z';},
    v=>{v.statistics.median.rounded_minor='201';},
    v=>{v.statistics.reference_interval.lower={exact_minor:{numerator:'900',denominator:'1'},rounded_minor:'900'};},
    v=>{v.data_source.population='marketplace_public_listings';},
    v=>{v.limitations=v.limitations.filter(c=>c!=='SYNTHETIC_DEMONSTRATION_ONLY');},
    v=>{v.limitations.reverse();},
    v=>{v.statistics.reference_interval.probabilities=['0.1','0.9'];},
    v=>{v.context.comparison.basis.price_kind='starting';},
  ])('inconsistent ok output is rejected (%#)',mutate=>{
    const result=analyzeComparablePrices(base());mutate(result);
    expect(schemas.analysisResultSchema.safeParse(result).success).toBe(false);
  });
  test.each([
    v=>{v.statistics=analyzeComparablePrices(base()).statistics;},
    v=>{v.reasons=[];},
    v=>{v.reasons=['NO_COMPARABLE_SAMPLES'];},
    v=>{v.accounting.sample_count=0;},
    v=>{v.freshness.source_read_at=v.computed_at;},
    v=>{v.evaluation_stage='statistics';},
    v=>{v.status='ok';},
  ])('inconsistent negative output cannot gain numerical authority (%#)',mutate=>{
    const input=noBatch(base());input.policy={state:'missing'};
    const result=analyzeComparablePrices(input);mutate(result);
    expect(schemas.analysisResultSchema.safeParse(result).success).toBe(false);
  });
  test('infrastructure unavailable schema contains no factual sample/evidence',()=>{
    const value={schema_version:'pricing-service-unavailable-v1a',status:'unavailable',code:'PRICING_TIMEOUT',retryable_in_turn:false,computed_at:base().as_of,statistics:null,accounting:null,evidence_ref:null};
    expect(schemas.unavailableResultSchema.parse(value)).toEqual(value);
    expect(schemas.unavailableResultSchema.safeParse({...value,accounting:{sample_count:0}}).success).toBe(false);
    expect(schemas.unavailableResultSchema.safeParse({...value,retryable_in_turn:true}).success).toBe(false);
  });
  test('canonical JSON excludes non-JSON/coerced values and sorts only object keys',()=>{
    expect(primitives.canonicalStringify({b:1,a:'1'})).toBe('{"a":"1","b":1}');
    expect(primitives.canonicalStringify(structuredClone({b:1,a:'1'}))).toBe('{"a":"1","b":1}');
    expect(primitives.canonicalStringify([2,1])).toBe('[2,1]');
    for(const value of [undefined,NaN,1.5,1n,new Date(),{a:undefined}]){
      expect(()=>primitives.canonicalStringify(value)).toThrow(TypeError);
    }
  });
  test('malformed arrays, cycles and hidden symbol keys cannot create ambiguous contract hashes',()=>{
    const sparse=[];sparse.length=1;sparse.extra='not an index';
    const cyclic={};cyclic.self=cyclic;
    for(const value of [sparse,cyclic,{[Symbol('hidden')]:1}]){
      expect(()=>primitives.canonicalStringify(value)).toThrow(TypeError);
    }
    const shared={key:'value'};
    expect(primitives.canonicalStringify([shared,shared])).toBe('[{"key":"value"},{"key":"value"}]');
  });
  test.each([[-1n,1n],[1n,0n],[1,2n]])('invalid rational kernel input %s/%s', (n,d)=>{
    expect(()=>primitives.rational(n,d)).toThrow(TypeError);
  });
  test('unapproved quantile or unsupported display cannot be coerced',()=>{
    expect(()=>primitives.quantile([primitives.rational(1n)],1n,10n)).toThrow(TypeError);
    expect(()=>formatMinor('01',2)).toThrow(TypeError);
    expect(()=>formatMinor('100',-1)).toThrow(TypeError);
    expect(()=>formatMinor(100,2)).toThrow(TypeError);
  });
});

describe('A14: import closure and side-effect isolation',()=>{
  const sourceDirectory=path.resolve(__dirname,'../../src/pricing');
  test('production import graph consists solely of three local modules, Zod and node:crypto',()=>{
    const expected={
      'analysis.js':['./primitives','./schemas'],
      'schemas.js':['./primitives','zod'],
      'primitives.js':['node:crypto'],
    };
    // Later authorized pricing modules may coexist; the analyzer closure stays exact.
    expect(fs.readdirSync(sourceDirectory)).toEqual(expect.arrayContaining(Object.keys(expected)));
    for(const [name,imports] of Object.entries(expected)){
      const source=fs.readFileSync(path.join(sourceDirectory,name),'utf8');
      const actual=[...source.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map(m=>m[1]).sort();
      expect(actual).toEqual(imports);
      expect(source).not.toMatch(/\b(?:fetch|eval|Function)\s*\(|\bimport\s*\(|process\.env|Date\.now|Math\.random|setTimeout|\b(?:readFile|writeFile|request|listen|connect)\s*\(/);
      expect(source).not.toMatch(/Number\s*\(\s*(?:o\.amount_minor|minor|numerator|denominator|value\.n)/);
    }
  });
  test('fresh Node load and evaluation under denied application/network/write imports succeeds without credentials',()=>{
    const target=path.join(sourceDirectory,'analysis.js');
    const zodRoot=path.dirname(require.resolve('zod/package.json'));
    const input=JSON.stringify(base());
    const script = [
      "const Module=require('node:module'), fs=require('node:fs'), path=require('node:path');",
      "const input=JSON.parse(process.argv[1]), root=process.argv[2], zodRoot=process.argv[3];",
      "const allowed=new Set(['analysis.js','schemas.js','primitives.js'].map(n=>path.join(root,n)));",
      "const load=Module._load, resolve=Module._resolveFilename, imports=[];",
      "Module._load=function(request,parent,isMain){",
      "const resolved=resolve.call(this,request,parent,isMain);",
      "if(resolved!=='node:crypto' && !allowed.has(resolved) && !resolved.startsWith(zodRoot+path.sep)) throw new Error('Forbidden import: '+request);",
      "imports.push(request);return load.apply(this,arguments);};",
      "let calls=0; const denied=()=>{calls++;throw new Error('Forbidden side effect');};",
      "for(const method of ['writeFileSync','appendFileSync','mkdirSync','unlinkSync','renameSync','createWriteStream'])fs[method]=denied;",
      "global.fetch=denied;const realNow=Date.now;Date.now=denied;",
      "try{const analyzer=require(path.join(root,'analysis.js'));",
      "const result=analyzer.analyzeComparablePrices(input);",
      "process.stdout.write(JSON.stringify({status:result.status,population:result.data_source.population,calls,imports}));",
      "}finally{Date.now=realNow;Module._load=load;}",
    ].join('\n');
    const child=spawnSync(process.execPath,['-e',script,input,sourceDirectory,zodRoot],{
      encoding:'utf8',env:{NODE_PATH:path.dirname(zodRoot)},timeout:20000,
    });
    expect(child.error).toBeUndefined();expect(child.stderr).toBe('');expect(child.status).toBe(0);
    const evidence=JSON.parse(child.stdout);
    expect(evidence.status).toBe('ok');expect(evidence.population).toBe('synthetic_fixture');expect(evidence.calls).toBe(0);
    expect(evidence.imports).toContain('node:crypto');
    expect(evidence.imports.some(name=>/pg|openai|stripe|ai-v3|marketplace|https?:/.test(name))).toBe(false);
  });
  test('policy metadata is explicitly a caller trust precondition, not a standalone organization verifier',()=>{
    const source=fs.readFileSync(path.join(sourceDirectory,'analysis.js'),'utf8');
    expect(source).toContain('cannot authenticate people, approval or real data');
    expect(schemas.policySlotSchema.parse({state:'unapproved',policy_id:'pending'}).state).toBe('unapproved');
  });
});

