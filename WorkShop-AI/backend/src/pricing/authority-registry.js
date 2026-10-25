'use strict';
// Server-owned authority, never loaded from a request policy or fixture provider.
const {z}=require('zod');
const {configurationV3Schema,configurationFor}=require('./trusted-configuration');
const {analyticsPolicySchema}=require('./observed-analytics');
const {digest}=require('./primitives');
const {AppError}=require('../utils/app-error');
const {CONTRACT_VERSION}=require('../ai-v3/services/pricing-runtime-integration');
const obj=s=>z.object(s).strict(),id=z.string().uuid(),ref=z.string().trim().min(1).max(160);
const purpose=z.enum(['policy','dataset','pilot']);
const authorities=new WeakSet();
const isAuthorityRegistry=value=>authorities.has(value);
const draftSchema=obj({configuration:configurationV3Schema,analytics_policy:analyticsPolicySchema.nullable()})
 .refine(v=>v.configuration.policy.environment==='production'
  &&v.configuration.policy.source_population==='marketplace_public_listings'
  &&v.configuration.source_registry?.length>0,'An explicit production declaration manifest is required.');
const approvalSchema=obj({purpose,reference:ref});
const deploymentSchema=obj({enabled:z.boolean(),version_id:id.nullable()}).refine(v=>!v.enabled||v.version_id!==null);
const admissionSchema=obj({version_id:id,expires_at:require('./schemas').instantSchema});
const fail=()=>{throw new AppError(503,'PRICING_AUTHORITY_UNAVAILABLE','Pricing authority is unavailable.');};
const contentDigest=v=>digest({configuration:v.configuration,analytics_policy:v.analytics_policy});
const utc=v=>v instanceof Date?v.toISOString():new Date(v).toISOString();
async function actor(client,userId,p=null){
 id.parse(userId);
 const u=await client.query("SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.id=$1 AND u.account_status='active' AND r.code='admin' FOR SHARE OF u,ur,r",[userId]);
 if(u.rows.length!==1)fail();
 if(p){const a=await client.query('SELECT user_id FROM pricing_approval_authorities WHERE user_id=$1 AND purpose=$2 AND revoked_at IS NULL FOR SHARE',[userId,p]);if(a.rows.length!==1)fail();}
}
function createAuthorityRegistry({instanceId,clock=()=>new Date().toISOString()}={}){
 async function installation(client){
  if(!id.safeParse(instanceId).success)fail();
  const r=(await client.query("SELECT i.instance_id,i.origin,current_database() AS database,shobj_description(d.oid,'pg_database') AS marker FROM pricing_registry_installation i JOIN pg_database d ON d.datname=current_database() WHERE i.singleton FOR SHARE OF i")).rows[0];
  // Disposable synthetic installations cannot be promoted by a client payload,
  // changed fixture policy, approval row or an environment flag.
  if(!r||r.instance_id!==instanceId||r.origin!=='genuine_marketplace'
   ||/^pricing_(product|functional|test)_/i.test(r.database)||/synthetic/i.test(r.marker??''))fail();
 }
 async function version(versionId,client){
  const row=(await client.query('SELECT * FROM pricing_registry_versions WHERE id=$1 FOR SHARE',[versionId])).rows[0];
  if(!row||row.revoked_at||utc(row.created_at)>clock())fail();
  const data=draftSchema.parse({configuration:row.configuration,analytics_policy:row.analytics_policy});
  if(contentDigest(data)!==row.content_digest)fail();
  configurationFor(data.configuration,{environment:'production',source_population:'marketplace_public_listings'},clock());
  const approvals=(await client.query('SELECT * FROM pricing_registry_approvals WHERE version_id=$1 ORDER BY purpose FOR SHARE',[versionId])).rows;
  if(approvals.length!==3)fail();
  for(const p of ['policy','dataset','pilot']){
   const a=approvals.find(a=>a.purpose===p);
   if(!a||a.revoked_at||a.approved_by===row.created_by||utc(a.approved_at)>clock()
    ||utc(a.approved_at)<utc(row.created_at))fail();
   await actor(client,a.approved_by,p);
   if(p==='policy'&&a.reference!==data.configuration.policy.approval.reference)fail();
  }
  return {...data,approvals};
 }
 async function load(scope,client){
  await installation(client);
  const deployment=(await client.query('SELECT * FROM pricing_registry_deployment WHERE singleton FOR SHARE')).rows[0];
  if(!deployment?.enabled||!deployment.version_id||!deployment.changed_by)fail();
  await actor(client,deployment.changed_by,'deployment');
  const v=await version(deployment.version_id,client);
  const admission=(await client.query("SELECT a.* FROM pricing_pilot_admissions a JOIN users u ON u.id=a.user_id JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE a.user_id=$1 AND u.account_status='active' AND r.code='customer' FOR SHARE OF a,u,ur,r",[scope.user_id])).rows[0];
  if(!admission||admission.revoked_at||admission.version_id!==deployment.version_id||utc(admission.expires_at)<=clock())fail();
  await actor(client,admission.admitted_by,'admission');
  const approval=p=>v.approvals.find(a=>a.purpose===p);
  return {...v,gate:{enabled:true,pilot_approval:approval('pilot').reference,
   dataset_approval:approval('dataset').reference,policy_approval:approval('policy').reference},
   grant_id:digest({grant_id:admission.grant_id,version_id:deployment.version_id,revision:deployment.revision,
    content:contentDigest(v),approvals:v.approvals.map(a=>({purpose:a.purpose,at:utc(a.approved_at),by:a.approved_by,reference:a.reference}))})};
 }
 const providers=Object.freeze({
  registry:Object.freeze({resolve:async(scope,client)=>(await load(scope,client)).configuration}),
  analyticsPolicyRegistry:Object.freeze({resolve:async(scope,client)=>(await load(scope,client)).analytics_policy}),
  deploymentGate:Object.freeze({resolve:async(scope,client)=>(await load(scope,client)).gate}),
  admissionProvider:Object.freeze({resolve:async(scope,client)=>{const v=await load(scope,client);return {user_id:scope.user_id,
   conversation_id:id.parse(scope.conversation_id),grant_id:digest({grant_id:v.grant_id,conversation_id:scope.conversation_id}),
   capability:'pricing-analysis-v1a',rollout:'approved_pilot',response_version:CONTRACT_VERSION};}}),
  load,version,
 });
 authorities.add(providers);return providers;
}
function createRegistryLifecycle({transaction,instanceId,clock=()=>new Date().toISOString()}){
 const reader=createAuthorityRegistry({instanceId,clock});
 return {
  async list(userId){return transaction(async client=>{await actor(client,userId);
   return (await client.query('SELECT id,content_digest,created_by,created_at,revoked_at FROM pricing_registry_versions ORDER BY created_at DESC,id DESC LIMIT 50')).rows;});},
  async inspect(userId,versionId){id.parse(versionId);return transaction(async client=>{await actor(client,userId);
   const row=(await client.query('SELECT * FROM pricing_registry_versions WHERE id=$1 FOR SHARE',[versionId])).rows[0];if(!row)fail();
   const approvals=(await client.query('SELECT purpose,approved_by,reference,approved_at,revoked_at FROM pricing_registry_approvals WHERE version_id=$1 ORDER BY purpose FOR SHARE',[versionId])).rows;
   return {...row,approvals};});},
  async draft(userId,input){const data=draftSchema.parse(input);return transaction(async client=>{
   await actor(client,userId);return (await client.query('INSERT INTO pricing_registry_versions(configuration,analytics_policy,content_digest,created_by) VALUES($1,$2,$3,$4) RETURNING id,created_at',
    [data.configuration,data.analytics_policy,contentDigest(data),userId])).rows[0];});},
  async approve(userId,versionId,input){id.parse(versionId);const p=approvalSchema.parse(input);return transaction(async client=>{
   await actor(client,userId,p.purpose);
   const v=(await client.query('SELECT * FROM pricing_registry_versions WHERE id=$1 FOR UPDATE',[versionId])).rows[0];
   if(!v||v.revoked_at||v.created_by===userId)fail();
   const data=draftSchema.parse({configuration:v.configuration,analytics_policy:v.analytics_policy});
   if(contentDigest(data)!==v.content_digest||p.purpose==='policy'&&p.reference!==data.configuration.policy.approval.reference)fail();
   return (await client.query('INSERT INTO pricing_registry_approvals(version_id,purpose,approved_by,reference) VALUES($1,$2,$3,$4) RETURNING purpose,approved_at',[versionId,p.purpose,userId,p.reference])).rows[0];});},
  async revoke(userId,versionId,p){id.parse(versionId);purpose.parse(p);return transaction(async client=>{
   await actor(client,userId,p);await client.query('UPDATE pricing_registry_approvals SET revoked_at=clock_timestamp() WHERE version_id=$1 AND purpose=$2 AND revoked_at IS NULL',[versionId,p]);return {revoked:true};});},
  async deploy(userId,input){const v=deploymentSchema.parse(input);return transaction(async client=>{
   await actor(client,userId,'deployment');
   if(v.enabled)await reader.version(v.version_id,client);
   await client.query('UPDATE pricing_registry_deployment SET enabled=$1,version_id=$2,revision=gen_random_uuid(),changed_by=$3 WHERE singleton',[v.enabled,v.version_id,userId]);return {enabled:v.enabled};});},
  async admit(userId,customerId,input){id.parse(customerId);const v=admissionSchema.parse(input);return transaction(async client=>{
   await actor(client,userId,'admission');if(v.expires_at<=clock())fail();await reader.version(v.version_id,client);
   await client.query('INSERT INTO pricing_pilot_admissions(user_id,version_id,admitted_by,expires_at) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET version_id=EXCLUDED.version_id,admitted_by=EXCLUDED.admitted_by,expires_at=EXCLUDED.expires_at,grant_id=gen_random_uuid(),revoked_at=NULL',[customerId,v.version_id,userId,v.expires_at]);return {admitted:true};});},
  async revokeAdmission(userId,customerId){id.parse(customerId);return transaction(async client=>{await actor(client,userId,'admission');await client.query('UPDATE pricing_pilot_admissions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL',[customerId]);return {revoked:true};});},
 };
}
module.exports={createAuthorityRegistry,isAuthorityRegistry,createRegistryLifecycle,draftSchema,approvalSchema,deploymentSchema,admissionSchema,contentDigest};
