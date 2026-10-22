'use strict';

const {createPricingRepository,PUBLIC_LISTING_SQL:sql}=require('../../src/pricing/pricing.repository');
const {queryIdentity,sourceVersion,PricingSourceError}=require('../../src/pricing/source-contract');
const {fixture,row,now}=require('./slice-b-helpers');
const {clone,uuid,seal}=require('./helpers');
function harness(rows=[row()]) {
  const input=fixture(true),client={query:jest.fn(async()=>({rows}))};
  const repository=createPricingRepository({clock:()=>now});
  const runtime={deadline_at:'2026-10-20T00:00:05.000Z'};
  const read=()=>repository.readCohort({context:input.context,policy:input.policy},client,runtime);
  return {input,client,repository,runtime,read};
}
describe('B repository: supplied-client SQL contract (no PostgreSQL execution)',()=>{
  test('one static parameterized source statement preserves exact trusted binding',async()=>{
    const h=harness();h.input.context.verified_only=true;seal(h.input);
    const data=await h.read();
    expect(h.client.query).toHaveBeenCalledTimes(1);
    const config=h.client.query.mock.calls[0][0];
    expect(config.text).toBe(sql);expect(config.values).toEqual([uuid(1),true,'41','29']);
    expect(config.text).not.toContain(uuid(1));expect(config.query_timeout).toBe(5000);
    expect(data.rows[0].price_minor).toBe('100');expect(data.source_kind).toBe('marketplace_schema');
    expect(sql).toMatch(/s\.category_id=\$1::uuid/);expect(sql).toMatch(/NOT \$2::boolean OR p\.verification_status='verified'/);
  });
  test.each(["s.status='active'","c.is_active","u.account_status='active'","p.operational_status='active'",
    "p.verification_status NOT IN ('rejected','suspended')","r.code='provider'","loc.visibility='public'",
    'loc.owner_user_id IS NULL','JOIN users u ON u.id=p.user_id','JOIN roles r ON r.id=ur.role_id'])(
    'query enforces %s',predicate=>expect(sql).toContain(predicate));
  test('Haversine, exact currency and bounded area/service acquisition are explicit',()=>{
    expect(sql).toContain('s.price_minor::text');expect(sql).toContain('s.currency');
    expect(sql).toContain('6371.0088');expect(sql).toContain('asin(sqrt(least(1.0,greatest(0.0,');
    expect(sql).toMatch(/ORDER BY psa.id LIMIT 257/);expect(sql).toMatch(/ORDER BY s.id LIMIT 257/);
    expect(sql).toContain('count(*) >= 257');expect(sql).toContain('jsonb_agg');
    expect(sql).toContain('SS.US');expect(sql).not.toMatch(/psa\.updated_at/);
  });
  test('selection has no price, budget, recommendation, text, private or write source',()=>{
    expect(sql).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE|SET|BEGIN|COMMIT|OFFSET|ILIKE|LIKE|FOR UPDATE|quotes|bookings|payments|user_interactions|recommendation_logs)\b/i);
    expect(sql).not.toMatch(/budget|rating|query_text|search_text|min_price|max_price|COALESCE|DEFAULT|random\(/i);
    expect(sql).not.toMatch(/price_minor\s*[<>=]/);expect(sql.match(/\$\d/g).every(p=>['$1','$2','$3','$4'].includes(p))).toBe(true);
  });
  test.each(['service_active','category_active','account_active','has_provider_role','provider_operational'])(
    'ineligible %s returned by a broken adapter is rejected, not counted',async field=>{
      const r=row();r[field]=false;await expect(harness([r]).read()).rejects.toMatchObject({code:'PRICING_SOURCE_INVALID'});
    });
  test.each(['rejected','suspended'])('ineligible verification %s is rejected',async verification_status=>{
    const r=row();r.verification_status=verification_status;
    await expect(harness([r]).read()).rejects.toMatchObject({code:'PRICING_SOURCE_INVALID'});
  });
  test('pending is public only when verified_only is false',async()=>{
    const r=row();r.verification_status='pending';const h=harness([r]);expect((await h.read()).rows).toHaveLength(1);
    h.input.context.verified_only=true;seal(h.input);
    await expect(h.read()).rejects.toMatchObject({code:'PRICING_SOURCE_INVALID'});
  });
  test('wrong category never becomes a sample',async()=>{
    const r=row();r.category_id=uuid(9);await expect(harness([r]).read()).rejects.toMatchObject({code:'PRICING_SOURCE_INVALID'});
  });
  test.each([
    r=>{r.areas=[];},r=>{r.areas[0].latitude=null;r.areas[0].longitude=null;r.areas[0].covered=false;},
    r=>{r.areas[0].latitude='80';r.areas[0].covered=false;},r=>{r.areas[0].visibility='private';},
    r=>{r.areas[0].owner_is_null=false;},r=>{r.areas[0].latitude='91';},
    r=>{r.areas[0].longitude=null;},r=>{r.areas[0].radius_km='0';},r=>{r.areas[0].radius_km='NaN';},
    r=>{r.areas[0].covered=false;},r=>{r.areas[0].latitude=null;},
  ])('missing/invalid/private/false geographic evidence fails explicitly (%#)',async mutate=>{
    const r=row();mutate(r);await expect(harness([r]).read()).rejects.toMatchObject({code:'PRICING_SOURCE_INVALID'});
  });
  test('another covering public area suffices; all bounded areas remain in source identity',async()=>{
    const r=row(),other=clone(r.areas[0]);other.id=uuid(999);other.latitude=null;other.longitude=null;other.covered=false;
    r.areas.push(other);const h=harness([r]);const data=await h.read();expect(data.rows).toHaveLength(1);
    expect(data.rows[0].areas).toHaveLength(2);const before=sourceVersion(data.rows[0]);
    data.rows[0].areas[1].radius_km='11.00';expect(sourceVersion(data.rows[0])).not.toBe(before);
  });
  test('exact duplicate services collapse; contradictory service values fail',async()=>{
    const r=row();expect((await harness([r,clone(r)]).read()).rows).toHaveLength(1);
    const changed=clone(r);changed.price_minor='999';
    await expect(harness([r,changed]).read()).rejects.toMatchObject({code:'PRICING_SOURCE_INVALID'});
  });
  test('area ordering canonicalizes without repeated counting',async()=>{
    const r=row(),other=clone(r.areas[0]);other.id=uuid(999);r.areas.unshift(other);
    const data=await harness([r]).read();expect(data.rows[0].areas.map(a=>a.id)).toEqual([uuid(300),uuid(999)]);
  });
  test.each([0,256,257])('read returns the full bounded %i-service source result',async n=>{
    const data=await harness(Array.from({length:n},(_,i)=>row(i))).read();expect(data.rows).toHaveLength(n);
  });
  test('258 returned rows fail instead of silently slicing',async()=>{
    await expect(harness(Array.from({length:258},(_,i)=>row(i))).read()).rejects.toMatchObject({code:'PRICING_SOURCE_INVALID'});
  });
  test('257 public areas produce resource failure, never an arbitrary coverage prefix',async()=>{
    const r=row();r.area_overflow=true;r.areas=Array.from({length:257},(_,i)=>({...r.areas[0],id:uuid(1000+i)}));
    await expect(harness([r]).read()).rejects.toMatchObject({code:'PRICING_RESOURCE_LIMIT'});
  });
  test('exact BIGINT text is retained; numeric driver values are invalid',async()=>{
    const r=row();r.price_minor='9223372036854775807';expect((await harness([r]).read()).rows[0].price_minor).toBe(r.price_minor);
    r.price_minor=9007199254740992;await expect(harness([r]).read()).rejects.toMatchObject({code:'PRICING_SOURCE_INVALID'});
  });
  test('null/malformed currency is preserved without TRY fallback',async()=>{
    const r=row();r.currency=null;expect((await harness([r]).read()).rows[0].currency).toBeNull();
    r.currency='try';expect((await harness([r]).read()).rows[0].currency).toBe('try');
  });
  test.each([['57014','PRICING_TIMEOUT'],['42P01','PRICING_SOURCE_UNAVAILABLE'],[undefined,'PRICING_SOURCE_UNAVAILABLE']])(
    'driver error %s sanitizes without raw SQL',async(code,expected)=>{
      const h=harness();h.client.query.mockRejectedValue(Object.assign(new Error('SECRET SQL private payload'),{code}));
      try{await h.read();throw Error('unexpected success');}catch(e){expect(e).toBeInstanceOf(PricingSourceError);
        expect(e.code).toBe(expected);expect(String(e)).not.toMatch(/SECRET|payload|SQL/);}
      expect(h.client.query).toHaveBeenCalledTimes(1);
    });
  test('cancelled/expired boundary makes no query and signal is forwarded',async()=>{
    const h=harness(),controller=new AbortController();h.runtime.signal=controller.signal;
    await h.read();expect(h.client.query.mock.calls[0][0].signal).toBe(controller.signal);
    controller.abort();h.client.query.mockClear();await expect(h.read()).rejects.toMatchObject({code:'PRICING_TIMEOUT'});
    expect(h.client.query).not.toHaveBeenCalled();
  });
  test('query identity is time-independent and binds context/policy/area rules',()=>{
    const input=fixture(true),original=queryIdentity(input.context,input.policy);
    expect(queryIdentity(clone(input.context),clone(input.policy))).toBe(original);
    input.context.geography.authority_revision++;seal(input);expect(queryIdentity(input.context,input.policy)).not.toBe(original);
  });
  test.each([
    r=>{r.service_revision='2026-02-30T12:00:00.000000Z';},
    r=>{r.service_revision='2026-10-19T12:00:01.000000Z';},
    r=>{r.areas.push(clone(r.areas[0]));},
  ])('incoherent source timestamps or duplicate areas fail (%#)',async mutate=>{
    const r=row();mutate(r);await expect(harness([r]).read()).rejects.toMatchObject({code:'PRICING_SOURCE_INVALID'});
  });
  test('missing client and synthetic context cannot select a production query',async()=>{
    const h=harness();await expect(h.repository.readCohort({context:h.input.context,policy:h.input.policy},null,h.runtime)).rejects.toMatchObject({code:'PRICING_SOURCE_INVALID'});
    const synthetic=fixture();await expect(h.repository.readCohort({context:synthetic.context,policy:synthetic.policy},h.client,h.runtime)).rejects.toMatchObject({code:'PRICING_SOURCE_INVALID'});
    expect(h.client.query).not.toHaveBeenCalled();
  });
});
