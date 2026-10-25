'use strict';
const {z}=require('zod');
const {instantSchema,minorSchema,exactMinorSchema}=require('./schemas');
const {declarationSchema}=require('./declaration-contract');
const {same,admittedDeclaration}=require('./trusted-configuration');
const {digest,median,rational,statisticValue,gcd,roundHalfEven}=require('./primitives');
const obj=s=>z.object(s).strict(),count=z.number().int().min(0).max(1000000);
const periodSchema=obj({start:instantSchema,end:instantSchema}).refine(p=>p.start<p.end);
const analyticsPolicySchema=obj({
 version:z.string().min(1).max(80),history_periods:z.array(periodSchema).min(2).max(12),
 demand_window:periodSchema,min_demand_total:count.refine(n=>n>0),min_bucket_count:count.refine(n=>n>0),
 season_length:z.number().int().min(1).max(90),holdout_buckets:z.number().int().min(2).max(90),
 min_training_buckets:z.number().int().min(2).max(366),max_mae:count,
}).superRefine((v,c)=>{
 if(v.history_periods.some((p,n)=>n&&v.history_periods[n-1].end>p.start)
  ||!/^\d{4}-\d{2}-\d{2}T00:00:00.000Z$/.test(v.demand_window.start)
  ||!/^\d{4}-\d{2}-\d{2}T00:00:00.000Z$/.test(v.demand_window.end)
  ||Date.parse(v.demand_window.end)-Date.parse(v.demand_window.start)>366*86400000)
  c.addIssue({code:'custom',message:'Use ordered complete UTC periods.'});
});
const signedFractionSchema=obj({numerator:z.string().regex(/^-?(0|[1-9]\d{0,39})$/).refine(v=>v!=='-0'),
 denominator:z.string().regex(/^[1-9]\d{0,39}$/)}).refine(v=>gcd(BigInt(v.numerator)<0n?-BigInt(v.numerator):BigInt(v.numerator),BigInt(v.denominator))===1n);
const historySchema=obj({status:z.enum(['observed_changes','insufficient_history','unavailable']),
 periods:z.array(obj({start:instantSchema,end:instantSchema,provider_count:count,sample_count:count,
  median_minor:minorSchema,median_exact:exactMinorSchema})).max(12),
 change:signedFractionSchema.nullable(),
 claim:z.literal('observed_provider_listing_changes_not_market_trend')}).superRefine((v,c)=>{
 if((v.status==='observed_changes')!==(v.change!==null)||v.status==='observed_changes'&&v.periods.length<2||v.status!=='observed_changes'&&v.periods.length)
  c.addIssue({code:'custom',message:'Insufficient history cannot release prices.'});
 if(v.periods.some((p,n)=>p.provider_count<2||p.sample_count<p.provider_count||p.end<=p.start
   ||n>0&&v.periods[n-1].end>p.start||roundHalfEven({n:BigInt(p.median_exact.numerator),d:BigInt(p.median_exact.denominator)}).toString()!==p.median_minor))
   c.addIssue({code:'custom',message:'Invalid historical period statistics.'});
 if(v.change&&v.periods.length>=2){
  const a=v.periods[0].median_exact,b=v.periods.at(-1).median_exact;
  if(BigInt(v.change.numerator)*BigInt(a.denominator)*BigInt(b.denominator)!==
    (BigInt(b.numerator)*BigInt(a.denominator)-BigInt(a.numerator)*BigInt(b.denominator))*BigInt(v.change.denominator))
    c.addIssue({code:'custom',message:'Invalid observed change.'});
 }
});
const demandSchema=obj({status:z.enum(['observed','insufficient_history','low_volume','incomplete_period','unavailable']),
 definition:z.literal('first_submitted_request_including_later_cancellations'),timezone:z.literal('UTC'),
 buckets:z.array(obj({start:instantSchema,end:instantSchema,count})).max(366)});
const forecastSchema=z.discriminatedUnion('status',[
 obj({status:z.enum(['insufficient_history','model_quality_insufficient','unavailable']),method:z.literal('seasonal_naive_v1')}),
 obj({status:z.literal('forecast'),method:z.literal('seasonal_naive_v1'),start:instantSchema,end:instantSchema,
  predicted_count:count,holdout_buckets:count,mae:signedFractionSchema,naive_mae:signedFractionSchema,
  claim:z.literal('baseline_estimate_not_validated_market_accuracy')}),
]);
const analyticsSchema=obj({schema_version:z.literal('pricing-observed-analytics-v1'),
 population:z.enum(['synthetic_fixture','marketplace_public_listings']),policy_version:z.string().max(80).nullable(),
 history:historySchema,time:obj({status:z.enum(['observed_period_comparison','insufficient_data','unavailable']),timezone:z.literal('UTC'),
  dynamic_surcharges:z.literal('unsupported'),message:z.literal('Observed confirmation periods do not establish weekend, night, emergency or seasonal surcharges.')}),
 demand:demandSchema,forecast:forecastSchema}).superRefine((v,c)=>{
 const bad=()=>c.addIssue({code:'custom',message:'Inconsistent observed analytics.'});
 if((v.history.status==='observed_changes')!==(v.time.status==='observed_period_comparison')
   ||v.demand.status!=='observed'&&v.demand.buckets.length)bad();
 if(v.demand.buckets.some((b,n)=>Date.parse(b.end)-Date.parse(b.start)!==86400000||n>0&&v.demand.buckets[n-1].end!==b.start))bad();
 const f=v.forecast;
 if(f.status==='forecast'&&(v.demand.status!=='observed'||!v.demand.buckets.length
   ||f.start!==v.demand.buckets.at(-1).end||Date.parse(f.end)-Date.parse(f.start)!==86400000
   ||BigInt(f.mae.numerator)<0n||BigInt(f.naive_mae.numerator)<0n
   ||BigInt(f.mae.numerator)*BigInt(f.naive_mae.denominator)>BigInt(f.naive_mae.numerator)*BigInt(f.mae.denominator)))bad();
});
function fraction(n,d=1n){const g=gcd(n<0n?-n:n,d);return {numerator:String(n/g),denominator:String(d/g)};}
function unavailableAnalytics(population){
 return {schema_version:'pricing-observed-analytics-v1',population,policy_version:null,
  history:{status:'unavailable',periods:[],change:null,claim:'observed_provider_listing_changes_not_market_trend'},
  time:{status:'unavailable',timezone:'UTC',dynamic_surcharges:'unsupported',message:'Observed confirmation periods do not establish weekend, night, emergency or seasonal surcharges.'},
  demand:{status:'unavailable',definition:'first_submitted_request_including_later_cancellations',timezone:'UTC',buckets:[]},
  forecast:{status:'unavailable',method:'seasonal_naive_v1'}};
}
function covers(areas,point){
 if(!point||!Array.isArray(areas)||areas.length>256)return false;
 return areas.some(a=>{
  if(a.latitude===null||a.longitude===null)return false;
  const lat=Number(a.latitude),lon=Number(a.longitude),radius=Number(a.radius_km),rad=n=>n*Math.PI/180;
  if(!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lon)||Math.abs(lon)>180||!(radius>0&&radius<=99999.99))return false;
  const h=Math.sin(rad(lat-Number(point.latitude))/2)**2+Math.cos(rad(Number(point.latitude)))*Math.cos(rad(lat))*Math.sin(rad(lon-Number(point.longitude))/2)**2;
  return 6371.0088*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))))<=radius;
 });
}
const eventSchema=obj({id:z.string().regex(/^[1-9]\d{0,18}$/),service_id:z.string().uuid(),provider_id:z.string().uuid(),
 provider_user_id:z.string().uuid(),provider_active:z.boolean(),category_id:z.string().uuid().nullable(),
 event_kind:z.enum(['confirmed','reviewed','invalidated']),recorded_at:instantSchema,
 snapshot:obj({declaration_id:z.string().uuid(),source_revision:z.string().max(40),amount_minor:minorSchema,currency:z.string().length(3),
  details:declarationSchema,confirmed_by:z.string().uuid(),confirmed_at:instantSchema,
  review_status:z.enum(['pending','verified','rejected']),reviewed_by:z.string().uuid().nullable(),reviewed_at:instantSchema.nullable(),
  areas:z.array(obj({latitude:z.string().nullable(),longitude:z.string().nullable(),radius_km:z.string()})).max(256)}).nullable()});
function historicalAnalysis({events,coverage_started_at,context,configuration,periods,now}){
 const none={status:'insufficient_history',periods:[],change:null,claim:'observed_provider_listing_changes_not_market_trend'};
 if(!context.comparison||!context.geography?.point||events.length>5000||!instantSchema.safeParse(coverage_started_at).success
  ||periods.some(p=>p.start<coverage_started_at||p.end>now))return none;
 if(!z.array(eventSchema).max(5000).safeParse(events).success)return none;
 const ids=new Set(),sorted=[...events].sort((a,b)=>a.recorded_at.localeCompare(b.recorded_at)||(BigInt(a.id)<BigInt(b.id)?-1:BigInt(a.id)>BigInt(b.id)?1:0));
 // Do not accept duplicated or future event identities, even for equal values.
 for(const e of events){if(ids.has(e.id)||e.recorded_at>now)return none;ids.add(e.id);}
 const revoked=new Set(events.filter(e=>e.snapshot?.review_status==='rejected').map(e=>e.snapshot.declaration_id));
 const out=[];
 for(const p of periods){
  const last=new Map();
  for(const e of sorted){if(e.recorded_at<p.end)last.set(e.service_id,e);}
  const provider=new Map();let sample=0;
  for(const e of last.values()){
   const s=e.snapshot,terms=declarationSchema.safeParse(s?.details);
   if(e.event_kind==='invalidated'||!s||e.category_id!==context.comparison.category_id||!e.provider_active||!terms.success||s.currency!==terms.data.currency.code
    ||!same(terms.data,{schema_version:'provider-price-declaration-v1',currency:context.comparison.currency,basis:context.comparison.basis,scope:context.comparison.scope})
    ||!configuration.packages.some(v=>v.category_id===e.category_id&&same(v.details,terms.data))
    ||!admittedDeclaration(configuration,s,e.category_id)||revoked.has(s.declaration_id)||s.review_status==='rejected'||s.confirmed_by!==e.provider_user_id
    ||s.confirmed_at>e.recorded_at||s.confirmed_at>=p.end||Date.parse(p.end)-Date.parse(s.confirmed_at)>=configuration.policy.max_price_age_seconds*1000
    ||!configuration.allowed_provenance.includes(s.review_status==='verified'?'independently_verified':'provider_declared')
    ||s.review_status==='verified'&&(!s.reviewed_by||s.reviewed_by===s.confirmed_by||!s.reviewed_at
      ||s.reviewed_at<s.confirmed_at||s.reviewed_at>e.recorded_at||s.reviewed_at>=p.end)
    ||!minorSchema.safeParse(s.amount_minor).success||!covers(s.areas,context.geography.point))continue;
   if(s.amount_minor==='0'&&configuration.policy.zero_price_rule==='exclude_zero')continue;
   if(!provider.has(e.provider_id))provider.set(e.provider_id,[]);
   provider.get(e.provider_id).push(rational(BigInt(s.amount_minor)));sample++;
  }
  if(provider.size<Math.max(2,configuration.policy.min_provider_count)||sample<configuration.policy.min_sample_count)return none;
  const value=statisticValue(median([...provider.values()].map(median)));
  out.push({...p,provider_count:provider.size,sample_count:sample,median_minor:value.rounded_minor,median_exact:value.exact_minor});
 }
 const a=out[0].median_exact,b=out.at(-1).median_exact;
 return {...none,status:'observed_changes',periods:out,change:fraction(BigInt(b.numerator)*BigInt(a.denominator)-BigInt(a.numerator)*BigInt(b.denominator),BigInt(a.denominator)*BigInt(b.denominator))};
}
function demandAnalysis({buckets,coverage_started_at,window,policy,now}){
 const base={definition:'first_submitted_request_including_later_cancellations',timezone:'UTC'};
 const no=status=>({...base,status,buckets:[]});
 if(!instantSchema.safeParse(coverage_started_at).success||window.start<coverage_started_at)return no('insufficient_history');
 if(window.end>now)return no('incomplete_period');
 const length=(Date.parse(window.end)-Date.parse(window.start))/86400000;
 if(!Number.isInteger(length)||length<1||length>366||buckets.length!==length)return no('incomplete_period');
 for(let i=0;i<length;i++)if(!count.safeParse(buckets[i].count).success
  ||buckets[i].start!==new Date(Date.parse(window.start)+i*86400000).toISOString()
  ||buckets[i].end!==new Date(Date.parse(window.start)+(i+1)*86400000).toISOString())return no('incomplete_period');
 if(buckets.reduce((s,b)=>s+b.count,0)<policy.min_demand_total||buckets.some(b=>b.count>0&&b.count<policy.min_bucket_count))return no('low_volume');
 return {...base,status:'observed',buckets};
}
function forecastDemand(demand,policy,asOf){
 const no=status=>({status,method:'seasonal_naive_v1'});
 if(demand.status!=='observed')return no('insufficient_history');
 if(asOf&&demand.buckets.at(-1)?.end!==asOf.slice(0,10)+'T00:00:00.000Z')return no('insufficient_history');
 const values=demand.buckets.map(b=>b.count),split=values.length-policy.holdout_buckets,lag=policy.season_length;
 if(split<Math.max(lag,policy.min_training_buckets))return no('insufficient_history');
 let seasonal=0n,naive=0n;
 for(let i=split;i<values.length;i++){seasonal+=BigInt(Math.abs(values[i]-values[i-lag]));naive+=BigInt(Math.abs(values[i]-values[i-1]));}
 const n=BigInt(policy.holdout_buckets);
 if(seasonal>naive||seasonal>BigInt(policy.max_mae)*n)return no('model_quality_insufficient');
 const end=demand.buckets.at(-1).end;
 return {status:'forecast',method:'seasonal_naive_v1',start:end,end:new Date(Date.parse(end)+86400000).toISOString(),
  predicted_count:values[values.length-lag],holdout_buckets:policy.holdout_buckets,mae:fraction(seasonal,n),naive_mae:fraction(naive,n),
  claim:'baseline_estimate_not_validated_market_accuracy'};
}
async function analyzeObserved({context,configuration,analyticsPolicy,repository,client,now}){
 if(!analyticsPolicy)return {value:unavailableAnalytics(context.source_population),commitment:digest({analytics:'unavailable'})};
 const policy=analyticsPolicySchema.parse(analyticsPolicy),raw=await repository.read(context,policy,client,now);
 const history=historicalAnalysis({...raw.history,context,configuration,periods:policy.history_periods,now});
 const demand=demandAnalysis({...raw.demand,window:policy.demand_window,policy,now});
 const value=analyticsSchema.parse({schema_version:'pricing-observed-analytics-v1',population:context.source_population,policy_version:policy.version,
  history,time:{...unavailableAnalytics(context.source_population).time,status:history.status==='observed_changes'?'observed_period_comparison':'insufficient_data'},
  demand,forecast:forecastDemand(demand,policy,now)});
 return {value,commitment:digest({configuration,policy,raw})};
}
module.exports={analyticsPolicySchema,analyticsSchema,signedFractionSchema,fraction,historicalAnalysis,demandAnalysis,forecastDemand,analyzeObserved,unavailableAnalytics,covers};
