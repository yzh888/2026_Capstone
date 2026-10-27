'use strict';
// One-off operational provisioning for the authorized Pricing pilot on a deployed
// marketplace database. Run inside the API container after AI_V3_PRICING_ENABLED
// and AI_V3_PRICING_INSTANCE_ID are set:
//   node scripts/provision-pricing-pilot.js --author a@x --approver b@x --pilot c@x[,d@x] --until 2026-11-30
// It records the installation and approval authorities (no HTTP route does this),
// confirms a standard-visit declaration for every active listing on behalf of its
// own provider (demo marketplace data only), then drafts, approves, deploys and
// admits through the same lifecycle used by /api/v1/admin/pricing-registry.
// Safe to re-run: authorities/admissions are upserted and a new immutable version
// is drafted and deployed each time.
const {withTransaction,closePool}=require('../src/config/database');
const {createDeclarationService}=require('../src/pricing/declaration.service');
const {currentDeclaration}=require('../src/pricing/declaration.repository');
const {createRegistryLifecycle,createAuthorityRegistry}=require('../src/pricing/authority-registry');
const {configurationV3Schema,declarationIdentity}=require('../src/pricing/trusted-configuration');
const {policyDigest,canonicalStringify}=require('../src/pricing/primitives');

const CURRENCY={code:'AUD',fraction_digits:2,registry_version:'workshop-ai-currencies-v1'};
const INCLUSIONS={labor:'included',materials:'excluded',tax:'included',travel:'included'};
const REFERENCE='WorkShop-AI capstone Pricing pilot 2026-S2';

function args(argv){
 const out={};
 for(let i=0;i<argv.length;i+=2){
  if(!argv[i].startsWith('--')||argv[i+1]===undefined)throw Error('Usage: --author EMAIL --approver EMAIL --pilot EMAIL[,EMAIL] --until YYYY-MM-DD');
  out[argv[i].slice(2)]=argv[i+1];
 }
 for(const k of ['author','approver','pilot','until'])if(!out[k])throw Error('Missing --'+k);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(out.until))throw Error('--until must be YYYY-MM-DD');
 // Inclusive last day: the pilot ends at the following UTC midnight.
 const until=new Date(out.until+'T00:00:00.000Z');until.setUTCDate(until.getUTCDate()+1);
 return {author:out.author.toLowerCase(),approver:out.approver.toLowerCase(),
  pilots:out.pilot.split(',').map(s=>s.trim().toLowerCase()).filter(Boolean),until:until.toISOString()};
}
async function userByEmail(client,email,role){
 const r=await client.query("SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE lower(u.email)=$1 AND u.account_status='active' AND r.code=$2",[email,role]);
 if(r.rows.length!==1)throw Error(`${email} is not an active ${role} account.`);
 return r.rows[0].id;
}
const key=slug=>slug.toLowerCase().replace(/[^a-z0-9._-]+/g,'-').replace(/^[^a-z0-9]+/,'').slice(0,60)||'category';
const detailsFor=category=>({schema_version:'provider-price-declaration-v1',currency:CURRENCY,
 basis:{price_kind:'fixed',unit:'job',quantity:'1'},
 scope:{scope_key:key(category.slug)+'.standard-visit',scope_version:'pilot-2026s2-v1',
  label:`${category.name} - standard visit`.slice(0,160),inclusions:INCLUSIONS,
  terms_key:'workshop-ai.standard-terms',terms_version:'pilot-2026s2-v1'}});
const same=(a,b)=>canonicalStringify(a)===canonicalStringify(b);

async function main(){
 const opt=args(process.argv.slice(2)),instanceId=process.env.AI_V3_PRICING_INSTANCE_ID;
 if(process.env.AI_V3_PRICING_ENABLED!=='true')throw Error('Set AI_V3_PRICING_ENABLED=true in .env and recreate the API container first.');
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(instanceId||''))throw Error('AI_V3_PRICING_INSTANCE_ID must be a lowercase UUID.');
 if(opt.author===opt.approver)throw Error('The approver must be a different admin from the author.');
 const now=new Date().toISOString();
 if(opt.until<=now)throw Error('--until must be in the future.');

 // 1. Installation and approval authorities.
 const ids=await withTransaction(async client=>{
  const author=await userByEmail(client,opt.author,'admin'),approver=await userByEmail(client,opt.approver,'admin');
  const pilots=[];for(const email of opt.pilots)pilots.push({email,id:await userByEmail(client,email,'customer')});
  const db=(await client.query("SELECT current_database() AS name,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0];
  if(/^pricing_(product|functional|test)_/i.test(db.name)||/synthetic/i.test(db.marker??''))throw Error('Refusing a disposable/synthetic database.');
  const existing=(await client.query('SELECT instance_id,origin FROM pricing_registry_installation')).rows[0];
  if(existing&&(existing.instance_id!==instanceId||existing.origin!=='genuine_marketplace'))
   throw Error('A different Pricing installation is already recorded; keep its AI_V3_PRICING_INSTANCE_ID.');
  if(!existing)await client.query("INSERT INTO pricing_registry_installation(instance_id,origin) VALUES($1,'genuine_marketplace')",[instanceId]);
  const grants=[[author,'deployment'],[author,'admission'],[approver,'policy'],[approver,'dataset'],[approver,'pilot']];
  for(const [user,purpose] of grants)await client.query('INSERT INTO pricing_approval_authorities(user_id,purpose) VALUES($1,$2) ON CONFLICT(user_id,purpose) DO UPDATE SET revoked_at=NULL',[user,purpose]);
  return {author,approver,pilots};
 });

 // 2. Provider declarations for every active listing, confirmed as its own provider.
 const listings=(await withTransaction(client=>client.query(`SELECT s.id,s.currency,p.user_id AS provider_user_id,c.id AS category_id,c.name,c.slug
  FROM services s JOIN providers p ON p.id=s.provider_id JOIN categories c ON c.id=s.category_id
  WHERE s.status='active' AND c.is_active ORDER BY c.name,s.id`))).rows;
 const declarations=createDeclarationService({transaction:withTransaction}),categories=new Map(),skipped=[];
 let confirmed=0,kept=0;
 for(const s of listings){
  const details=detailsFor(s);
  if(s.currency!==CURRENCY.code){skipped.push(`${s.id} (${s.currency})`);continue;}
  try{
   const row=await declarations.get('service',s.id,s.provider_user_id);
   if(row.details&&same(row.details,details))kept++;
   else{await declarations.confirm('service',s.id,s.provider_user_id,{details,expected_amount_minor:row.amount_minor,expected_revision:row.source_revision});confirmed++;}
   categories.set(s.category_id,{category_id:s.category_id,details});
  }catch(error){skipped.push(`${s.id} (${error.code||error.message})`);}
 }
 if(!categories.size)throw Error('No eligible AUD listings to declare.');

 // 3. Bind exactly the current declarations into the version's source registry.
 const source_registry=(await withTransaction(client=>client.query(`SELECT d.id AS declaration_id,d.details,d.amount_minor::text AS declared_amount_minor,
  d.currency AS declared_currency,d.category_id AS declared_category_id,d.source_revision AS declared_revision,
  s.price_minor::text AS amount_minor,s.currency,s.category_id,
  to_char(s.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS source_revision,
  to_char(d.confirmed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS confirmed_at,d.review_status,d.confirmed_by,d.reviewed_by,
  to_char(d.reviewed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS reviewed_at
  FROM pricing_declarations d JOIN services s ON s.id=d.service_id WHERE s.status='active' ORDER BY d.id`))).rows
  .filter(d=>currentDeclaration(d)&&categories.has(d.category_id))
  .map(d=>({declaration_id:d.declaration_id,source_revision:d.declared_revision,declaration_digest:declarationIdentity(d,d.category_id)}));

 // 4. Policy and configuration; thresholds keep single-provider categories honest.
 const policy={policy_id:'workshop-ai-pricing-pilot',policy_version:'pilot-2026s2-'+now.slice(0,10),policy_digest:'',
  environment:'production',approval:{kind:'backend_product_approved',reference:REFERENCE,approved_at:now},
  valid_from:now,valid_until:opt.until,source_population:'marketplace_public_listings',currencies:[CURRENCY],
  min_sample_count:3,min_provider_count:3,
  max_price_age_seconds:Math.ceil((Date.parse(opt.until)-Date.parse(now))/1000)+86400,evidence_ttl_seconds:300,
  zero_price_rule:'exclude_zero',release_counts:'exact_public_listing_counts',provider_weighting:'median_per_provider',
  scope_match:'exact_versioned_scope',geography_match:'published_coverage_haversine_v1',median_method:'exact-middle-v1',
  quantile_method:'linear-rank-nminus1-v1',rounding_method:'minor-half-even-v1',private_aggregation:'disabled'};
 policy.policy_digest=policyDigest(policy);
 const configuration=configurationV3Schema.parse({configuration_version:'pricing-source-configuration-v3',
  catalogue_version:'workshop-ai-standard-visits-v1',policy,
  packages:[...categories.values()].map(c=>({id:c.details.scope.scope_key,category_id:c.category_id,details:c.details})),
  allowed_provenance:['provider_declared','independently_verified'],source_registry});

 // 5. Draft (author) -> three approvals (separate approver) -> deploy -> admit.
 const lifecycle=createRegistryLifecycle({transaction:withTransaction,instanceId});
 const version=await lifecycle.draft(ids.author,{configuration,analytics_policy:null});
 for(const purpose of ['policy','dataset','pilot'])await lifecycle.approve(ids.approver,version.id,{purpose,reference:REFERENCE});
 await lifecycle.deploy(ids.author,{enabled:true,version_id:version.id});
 for(const p of ids.pilots)await lifecycle.admit(ids.author,p.id,{version_id:version.id,expires_at:opt.until});

 // 6. Check exactly what the capability endpoint will evaluate per pilot customer.
 const registry=createAuthorityRegistry({instanceId}),checks=[];
 for(const p of ids.pilots){
  try{await withTransaction(client=>registry.load({user_id:p.id},client));checks.push(`${p.email}: enabled`);}
  catch(error){checks.push(`${p.email}: FAILED (${error.code||error.message})`);}
 }
 console.log(JSON.stringify({version_id:version.id,valid_until:opt.until,packages:configuration.packages.map(p=>p.id),
  declarations:{confirmed,kept,bound:source_registry.length,skipped},pilots:checks},null,2));
 if(checks.some(c=>c.includes('FAILED')))process.exitCode=1;
}
main().catch(error=>{console.error('Pricing provisioning failed:',error.message);process.exitCode=1;}).finally(closePool);
