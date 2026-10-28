const crypto = require('node:crypto');
const { installTestSchema, dropTestSchema, testSchema } = require('./helpers/test-schema');
process.env.AI_V3_ENABLED='false';
const express=require('express'),request=require('supertest'),{Client}=require('pg');
const {getDatabaseConfig}=require('../src/config/env');
const {getPool,closePool}=require('../src/config/database');
const {createAiV3Runtime}=require('../src/ai-v3');
const {createConversationService}=require('../src/ai-v3/services/conversation.service');
const {createPricingMarketplaceService}=require('../src/ai-v3/services/pricing-marketplace');
const {getAiV3RuntimeConfig}=require('../src/ai-v3/config/env');
const {createRouter}=require('../src/ai-v3/http/routes');
const {createPricingDeclarationRouter}=require('../src/routes/pricing-declaration.routes');
const {createDeclarationService}=require('../src/pricing/declaration.service');
const {createTokenPair}=require('../src/services/token.service');
const {createProviderEvidenceRepository}=require('../src/ai-v3/repositories/provider-evidence.repository');
const {PUBLIC_LISTING_SQL}=require('../src/pricing/pricing.repository');
const {base,clone}=require('./pricing/helpers');
const {policyDigest}=require('../src/pricing/primitives');
const suite=process.env.V3_DELIVERY_DATABASE?describe:describe.skip;
jest.setTimeout(60000);
const S='"'+testSchema+'"',first="I'm in Synthetic City. I need someone who can repair a kitchen faucet.",second='Actually, the kitchen faucet only leaks when I turn it off. Please update my repair requirements and reconsider whether the same provider is suitable. The location is still Synthetic City.';
let db,customer,outsider,admin,parent,category,location,providers=[],services=[],configuration,details,requestId,quoteId,beforeLock,txNumber=0;
const trace=[];
const clock=()=>new Date().toISOString();
const auth=u=>({Authorization:'Bearer '+createTokenPair({id:u.id,roles:u.roles}).response.accessToken});
async function user(role){const id=crypto.randomUUID();await db.query(`INSERT INTO ${S}.users(id,email,display_name) VALUES($1,$2,'[TEST] delivery actor')`,[id,id+'@example.invalid']);await db.query(`INSERT INTO ${S}.user_roles(user_id,role_id) SELECT $1,id FROM ${S}.roles WHERE code=$2`,[id,role]);return{id,roles:[role]};}
async function transaction(work){
 const c=await getPool().connect(),id=++txNumber;
 const proxy={query:async(...args)=>{const text=typeof args[0]==='string'?args[0]:args[0].text;
   if(text.startsWith('LOCK TABLE services')&&beforeLock){const hook=beforeLock;beforeLock=null;await hook();}
   trace.push({id,text});return c.query(...args);}};
 try{await c.query('BEGIN');await c.query("SET LOCAL statement_timeout='5000'; SET LOCAL lock_timeout='5000'");const value=await work(proxy);await c.query('COMMIT');return value;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
function call(name,args={}){return{status:'completed',output:[{type:'function_call',call_id:'test_'+crypto.randomUUID(),name,arguments:JSON.stringify(args)}],usage:{input_tokens:1,output_tokens:1}};}
function terminal(decision,pricing){return{status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(pricing?{decision}:decision)}]}],usage:{input_tokens:1,output_tokens:1}};}
function task(text,follow=false,selected=location,refinement={id:'leak_when_off',description:'only leaks when I turn it off',importance:'preference'}){return{problem_description:text,category_ids:[category],location_selection:follow?null:selected,
 budget_min_minor:null,budget_max_minor:null,currency:null,starts_at:null,ends_at:null,timezone:null,urgency:null,
 needs:[{id:'basic_service',description:text,importance:'preference'},...(follow?[refinement]:[])],require_schedule_overlap:false,verified_only:false};}
function model(mode,{city='Synthetic City',district=null,locationId=location,refinement={id:'leak_when_off',description:'only leaks when I turn it off',importance:'preference'}}={}){let turn=0,chosen;const calls=[];return{calls,async createResponse(input){
 calls.push(input);const observations=input.input.filter(i=>i.type==='function_call_output').map(i=>JSON.parse(i.output));if(!observations.length)turn++;
 const step=observations.length,last=observations.at(-1);const pricing=input.tools?.some(t=>t.name==='get_market_price_insights')||mode!=='recommend';
 if(last?.status==='error'||last?.tool_name==='update_task_state'&&!last.data.accepted)throw Error('Scripted valid proposal was rejected');
 if(mode==='recommend'){
  if(turn===1){if(step===0)return call('get_service_categories');if(step===1)return call('resolve_location',{country_code:'TR',city,district,limit:5});if(step===2)return call('update_task_state',{task:task('repair a kitchen faucet',false,locationId)});}
  else if(step===0)return call('update_task_state',{task:task('repair a kitchen faucet',true,locationId,refinement)});
  const searchStep=turn===1?3:1;
  if(step===searchStep)return call('search_providers',{category_ids:[category],query_text:null});
  if(step===searchStep+1){chosen={provider_id:last.data.candidates[0].provider_id,service_id:last.data.candidates[0].service.service_id};return call('get_provider_details',{provider_ids:[chosen.provider_id],service_ids:[chosen.service_id]});}
  const fact=last.fact_references.find(f=>f.service_id===chosen.service_id&&f.fact_path==='/service/description');
  return terminal({status:'recommendations',clarification:null,recommendations:[{provider_id:chosen.provider_id,service_id:chosen.service_id,
   rationales:[{need_id:'basic_service',relation:'possible_fit',evidence_ids:[fact.id]},...(turn>1?[{need_id:refinement.id,relation:'insufficient_evidence',evidence_ids:[fact.id]}]:[])],caveat_codes:[]}]},false);
 }
 if(turn===1){
  if(step===0)return call('get_service_categories');
  if(mode==='quote'){
   if(step===1)return call('update_task_state',{task:task('quote',false,'current_form')});
   if(step===2)return call('get_market_price_insights');
  }else{
   if(step===1)return call('resolve_location',{country_code:'TR',city:'Synthetic City',district:null,limit:5});
   if(step===2)return call('update_task_state',{task:task('plumber')});
   if(step===3)return call('get_market_price_insights');
  }
 }else if(step===0)return call('get_market_price_insights');
 return terminal({schema_version:'ai-v3-pricing-decision-v1a',status:'pricing_analysis',insight_ref:last.insight_ref},pricing);
}};}
async function appFor(m,pricing=false,race){
 const config=getAiV3RuntimeConfig({AI_V3_ENABLED:'true',AI_V3_API_KEY:'synthetic-never-sent',AI_V3_REFERENCE_SECRET:'de'.repeat(32),AI_V3_MODEL:'gpt-6-luna'});
 let service;
 if(pricing)service=createPricingMarketplaceService({enabled:true,mode:'offline_mock',transaction,clock,registry:{resolve:async()=>configuration},
  database:process.env.V3_DELIVERY_DATABASE,marker:process.env.V3_DELIVERY_MARKER,config,responsesClient:m,createRuntime:createAiV3Runtime});
 else{const original=createAiV3Runtime(config,{transaction,responsesClient:m});const runtime=race?{...original,renderFinal:async(...args)=>{await race();return original.renderFinal(...args);}}:original;service=createConversationService({config,runtime,transaction});}
 await service.initialize();const app=express();app.use(express.json());app.use('/api/v1/ai-v3',createRouter(service));return app;
}
async function create(app){const r=await request(app).post('/api/v1/ai-v3/conversations').set(auth(customer)).send({client_request_id:crypto.randomUUID(),locale:'en',timezone:'Europe/Istanbul'});expect(r.status).toBe(201);return r.body.data;}
async function history(app,id,u=customer){return request(app).get('/api/v1/ai-v3/conversations/'+id).set(auth(u));}
async function send(app,c,text,extra={}){return request(app).post('/api/v1/ai-v3/conversations/'+c.id+'/messages').set(auth(customer)).send({client_request_id:crypto.randomUUID(),expected_revision:c.state_revision,text,...extra});}
async function businessCounts(){const out={};for(const table of ['service_requests','quotes','bookings','payments','conversations','messages','service_request_attachments'])out[table]=(await db.query(`SELECT count(*)::int n FROM ${S}.${table}`)).rows[0].n;return out;}
async function confirm(kind,id,provider){const svc=createDeclarationService({transaction});const row=await svc.get(kind,id,provider.id);return svc.confirm(kind,id,provider.id,{details,expected_amount_minor:row.amount_minor,expected_revision:row.source_revision});}

suite('fresh combined Main + V3 + Pricing PostgreSQL acceptance',()=>{
 beforeAll(async()=>{
  expect(process.env.DB_NAME).toBe(process.env.V3_DELIVERY_DATABASE);expect(process.env.DB_NAME).toMatch(/^pricing_product_[a-f0-9]{8}$/);expect(process.env.DB_NAME).not.toBe('pricing_product_9fc482a1');
  const cfg={...getDatabaseConfig()};delete cfg.options;const probe=new Client(cfg);await probe.connect();const identity=(await probe.query("SELECT current_database() db,shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()")).rows[0];expect(identity).toEqual({db:process.env.V3_DELIVERY_DATABASE,marker:process.env.V3_DELIVERY_MARKER});await probe.end();
  await installTestSchema();db=new Client(getDatabaseConfig());await db.connect();customer=await user('customer');outsider=await user('customer');admin=await user('admin');
  parent=crypto.randomUUID();category=crypto.randomUUID();location=crypto.randomUUID();
  await db.query(`INSERT INTO ${S}.categories(id,name,slug) VALUES($1,'[TEST] parent',$2)`,[parent,'test-parent-'+parent]);
  await db.query(`INSERT INTO ${S}.categories(id,parent_id,name,slug) VALUES($1,$2,'Synthetic Plumbing',$3)`,[category,parent,'test-plumbing-'+category]);
  await db.query(`INSERT INTO ${S}.locations(id,country_code,city,latitude,longitude) VALUES($1,'TR','Synthetic City',41,29)`,[location]);
  const input=base(),p=input.policy.value;Object.assign(p,{valid_from:new Date(Date.now()-1000).toISOString(),valid_until:new Date(Date.now()+86400000).toISOString()});p.approval.approved_at=p.valid_from;p.policy_digest=policyDigest(p);
  details={schema_version:'provider-price-declaration-v1',currency:input.context.comparison.currency,basis:input.context.comparison.basis,scope:input.context.comparison.scope};
  configuration={configuration_version:'pricing-source-configuration-v3',catalogue_version:'synthetic-delivery-v1',policy:p,packages:[{id:'synthetic.standard',category_id:category,details}],allowed_provenance:['provider_declared','independently_verified']};
  for(let n=0;n<3;n++){
   const u=await user('provider'),id=crypto.randomUUID(),sid=crypto.randomUUID();providers.push({...u,providerId:id});services.push(sid);
   await db.query(`INSERT INTO ${S}.providers(id,user_id,business_name,profile_description) VALUES($1,$2,'[TEST] synthetic plumbing','[TEST] General plumbing only')`,[id,u.id]);
   await db.query(`INSERT INTO ${S}.services(id,provider_id,category_id,title,description,price_minor,currency,status) VALUES($1,$2,$3,'[TEST] kitchen faucet repair','[TEST] General kitchen faucet repair; no specialist symptom claim',$4,'TRY','active')`,[sid,id,category,String((n+1)*12000)]);
   await db.query(`INSERT INTO ${S}.provider_service_areas(provider_id,location_id,radius_km) VALUES($1,$2,10)`,[id,location]);await confirm('service',sid,u);
  }
  requestId=crypto.randomUUID();quoteId=crypto.randomUUID();
  await db.query(`INSERT INTO ${S}.service_requests(id,customer_id,category_id,location_id,raw_query,description,currency,status) VALUES($1,$2,$3,$4,'[TEST] standard job','[TEST] synthetic quotation','TRY','open')`,[requestId,customer.id,category,location]);
  await db.query(`INSERT INTO ${S}.quotes(id,service_request_id,provider_id,service_id,amount_minor,currency,message,expires_at) VALUES($1,$2,$3,$4,30000,'TRY','[TEST] quotation',now()+interval '1 day')`,[quoteId,requestId,providers[0].providerId,services[0]]);await confirm('quote',quoteId,providers[0]);
 });
 afterAll(async()=>{await closePool();if(db)await db.end();await dropTestSchema();});
 afterEach(async()=>{beforeLock=null;await db.query(`UPDATE ${S}.categories SET is_active=true WHERE id=$1`,[parent]);const restored=await db.query(`UPDATE ${S}.services SET status='active' WHERE id=ANY($1::uuid[]) AND status<>'active' RETURNING id`,[services]);for(const row of restored.rows)await confirm('service',row.id,providers[services.indexOf(row.id)]);});

 test('actual public migration ledger matches all local source checksums and Pricing starts disabled',async()=>{
  const {getOrderedSqlFiles,migrationDirectory,readSqlFile}=require('../database/scripts/common');
  const local=getOrderedSqlFiles(migrationDirectory).map(readSqlFile);
  const numbers=local.map(m=>Number(m.filename.slice(0,3)));
  // Numbers are unique and increasing; gaps are allowed (030 is reserved by another member).
  expect(numbers).toEqual([...new Set(numbers)].sort((a,b)=>a-b));
  expect(numbers).toEqual(expect.arrayContaining([...Array.from({length:29},(_,i)=>i+1),31]));
  const ledger=(await db.query('SELECT filename,trim(checksum) checksum FROM public.schema_migrations ORDER BY filename')).rows;
  expect(ledger).toEqual(local.map(({filename,checksum})=>({filename,checksum})));
  const deployment=(await db.query(`SELECT enabled,version_id FROM ${S}.pricing_registry_deployment`)).rows;
  expect(deployment).toEqual([{enabled:false,version_id:null}]);
  for(const table of ['pricing_registry_installation','pricing_approval_authorities','pricing_registry_versions','pricing_registry_approvals','pricing_pilot_admissions'])
   expect((await db.query(`SELECT count(*)::int n FROM ${S}.${table}`)).rows[0].n).toBe(0);
  const triggers=(await db.query('SELECT tgname FROM pg_trigger WHERE tgrelid=$1::regclass AND NOT tgisinternal',[testSchema+'.pricing_declarations'])).rows.map(r=>r.tgname);
  expect(triggers).toContain('pricing_declaration_event');
 });
 test('Campaign RESTRICT, source CASCADE and transaction rollback preserve ownership data',async()=>{
  await expect(transaction(async client=>{
   const campaign=crypto.randomUUID();
   await client.query("INSERT INTO campaigns(id,title,description,target_type,starts_at,ends_at,created_by) VALUES($1,'[TEST] campaign','[TEST] deletion constraints','service',now(),now()+interval '1 day',$2)",[campaign,admin.id]);
   await client.query('INSERT INTO campaign_services(campaign_id,service_id) VALUES($1,$2)',[campaign,services[2]]);
   await client.query('SAVEPOINT restricted_delete');
   await expect(client.query('DELETE FROM services WHERE id=$1',[services[2]])).rejects.toMatchObject({code:'23503'});
   await client.query('ROLLBACK TO SAVEPOINT restricted_delete');
   await client.query('DELETE FROM campaigns WHERE id=$1',[campaign]);
   await client.query('DELETE FROM services WHERE id=$1',[services[2]]);
   expect((await client.query('SELECT count(*)::int n FROM pricing_declarations WHERE service_id=$1',[services[2]])).rows[0].n).toBe(0);
   expect((await client.query('SELECT count(*)::int n FROM pricing_declaration_events WHERE service_id=$1',[services[2]])).rows[0].n).toBe(0);
   throw Error('controlled cascade rollback');
  })).rejects.toThrow('controlled cascade rollback');
  expect((await db.query(`SELECT count(*)::int n FROM ${S}.services WHERE id=$1`,[services[2]])).rows[0].n).toBe(1);
  expect((await db.query(`SELECT count(*)::int n FROM ${S}.pricing_declarations WHERE service_id=$1`,[services[2]])).rows[0].n).toBe(1);
 });
 test('request deletion cascades prospective demand only inside the rolled-back transaction',async()=>{
  await expect(transaction(async client=>{
   // Main protects requests referenced by Quotes. Delete the owned synthetic quote first inside this rollback.
   await client.query('DELETE FROM quotes WHERE id=$1',[quoteId]);
   await client.query('DELETE FROM service_requests WHERE id=$1',[requestId]);
   expect((await client.query('SELECT count(*)::int n FROM pricing_demand_events WHERE request_id=$1',[requestId])).rows[0].n).toBe(0);
   throw Error('controlled demand rollback');
  })).rejects.toThrow('controlled demand rollback');
  expect((await db.query(`SELECT count(*)::int n FROM ${S}.pricing_demand_events WHERE request_id=$1`,[requestId])).rows[0].n).toBe(1);
 });
 test.each([true,false])('Provider and Pricing agree when child active / parent active=%s',async active=>{
  await db.query(`UPDATE ${S}.categories SET is_active=$2 WHERE id=$1`,[parent,active]);
  const provider=await createProviderEvidenceRepository().search({categories:[category],verified:false,location:{latitude:41,longitude:29},query:null,after:null,limit:20},db);
  const prices=(await db.query(PUBLIC_LISTING_SQL,[category,false,'41','29'])).rows;
  expect(provider.map(x=>x.service_id).sort()).toEqual(prices.map(x=>x.service_id).sort());expect(prices).toHaveLength(active?3:0);
 });
 test('inactive services are excluded consistently',async()=>{
  await db.query(`UPDATE ${S}.services SET status='inactive' WHERE id=$1`,[services[0]]);
  const p=await createProviderEvidenceRepository().search({categories:[category],verified:false,location:{latitude:41,longitude:29},query:null,after:null,limit:20},db);
  const q=(await db.query(PUBLIC_LISTING_SQL,[category,false,'41','29'])).rows;expect(p.map(x=>x.service_id).sort()).toEqual(q.map(x=>x.service_id).sort());expect(q).toHaveLength(2);
 });
 test('authenticated real-persistence two-turn recommendations retain owned needs and fresh revision-2 facts',async()=>{
  const m=model('recommend'),app=await appFor(m),c=await create(app),before=await businessCounts();
  const a=await send(app,c,first);expect(a.status).toBe(200);expect(a.body.data.status).toBe('completed');expect(a.body.data.response.status).toBe('recommendations');
  const h=(await history(app,c.id)).body.data;expect(h.state_revision).toBe(1);
  const b=await send(app,h,second);expect(b.status).toBe(200);expect(b.body.data.response.status).toBe('recommendations');
  const saved=(await history(app,c.id)).body.data;expect(saved.state_revision).toBe(2);expect(saved.task_state.needs.map(n=>n.id)).toEqual(['basic_service','leak_when_off']);expect(saved.task_state.metadata.location_authority).toEqual({status:'active',revision:1});
  expect(saved.task_state.source_refs.filter(x=>x.field==='needs').map(x=>x.message_id)).toEqual(expect.arrayContaining([a.body.data.turn_id,b.body.data.turn_id]));
  const card=b.body.data.response.recommendations[0];expect(card.service.description).toContain('[TEST]');expect(card.rationales.map(r=>[r.need_id,r.relation])).toEqual([['basic_service','possible_fit'],['leak_when_off','insufficient_evidence']]);
  const events=(await db.query(`SELECT * FROM ${S}.ai_tool_events WHERE turn_id=$1`,[b.body.data.turn_id])).rows;expect(events.filter(e=>['search_providers','get_provider_details'].includes(e.tool_name)).map(e=>e.task_revision)).toEqual([2,2]);
  const facts=events.flatMap(e=>e.result?.evidence??[]);expect(card.evidence_ids.every(id=>facts.some(f=>f.id===id))).toBe(true);
  const secondRequest=m.calls.find(x=>x.input.filter(i=>i.type==='function_call_output').length===0&&JSON.stringify(x.input).includes('only leaks'));const secondContext=JSON.stringify(JSON.parse(secondRequest.input[0].content));
  expect(secondContext).toContain('"historical":true');expect(secondContext).toContain('"authoritative":false');
  expect(m.calls.every(x=>!x.tools||x.tools.length===6)).toBe(true);expect(m.calls.every(x=>x.instructions.includes('output_language'))).toBe(true);expect(await businessCounts()).toEqual(before);expect((await history(app,c.id,outsider)).status).toBe(404);
 });
 test('exact live sink continuation preserves epoch 1 and commits revision-2 grounded facts with separate owned needs',async()=>{
  // Synthetic catalogue/coverage point, not a claim about real geography.
  // This case requires the suite's explicitly disposable PostgreSQL environment.
  const destination=crypto.randomUUID();
  await db.query(`INSERT INTO ${S}.locations(id,country_code,city,district,latitude,longitude) VALUES($1,'TR','Istanbul','Kadıköy',41,29)`,[destination]);
  const firstText="I'm in Kadıköy, Istanbul. I need someone who can repair a kitchen faucet.";
  const followup='There is also water dripping underneath the sink. Please keep repairing the kitchen tap as my main task. What options do I have?';
  const symptom={id:'sink_drip',description:'water dripping underneath the sink',importance:'preference'};
  const m=model('recommend',{city:'Istanbul',district:'Kadıköy',locationId:destination,refinement:symptom});
  const app=await appFor(m),c=await create(app),before=await businessCounts();
  expect(c.state_revision).toBe(0);
  const firstTurn=await send(app,c,firstText);
  expect(firstTurn.status).toBe(200);
  expect(firstTurn.body.data).toMatchObject({status:'completed',response:{status:'recommendations',task_revision:1}});
  const firstRead=await history(app,c.id);
  expect(firstRead.status).toBe(200);
  expect(firstRead.body.data).toMatchObject({state_revision:1,task_state:{metadata:{location_authority:{status:'active',revision:1}}}});
  const secondTurn=await send(app,firstRead.body.data,followup);
  expect(secondTurn.status).toBe(200);
  expect(secondTurn.body.data).toMatchObject({status:'completed',response:{status:'recommendations',task_revision:2}});
  const recovered=await history(app,c.id);
  expect(recovered.status).toBe(200);
  const saved=recovered.body.data;
  expect(saved.state_revision).toBe(2);
  expect(saved.task_state.metadata.location_authority).toEqual({status:'active',revision:1});
  expect(saved.task_state.location_ref).toBe(firstRead.body.data.task_state.location_ref);
  expect(saved.task_state.metadata.pending_clarification).toBeNull();
  expect(saved.task_state.needs).toEqual([{id:'basic_service',description:'repair a kitchen faucet',importance:'preference'},symptom]);
  expect(saved.task_state.source_refs.filter(r=>r.field==='needs')).toEqual([
   {field:'needs',message_id:firstTurn.body.data.turn_id,quote:firstText},
   {field:'needs',message_id:secondTurn.body.data.turn_id,quote:followup},
  ]);
  const events=(await db.query(`SELECT * FROM ${S}.ai_tool_events WHERE turn_id=$1`,[secondTurn.body.data.turn_id])).rows;
  expect(events).toHaveLength(3);
  expect(events.every(e=>e.conversation_id===c.id&&e.turn_id===secondTurn.body.data.turn_id&&e.status==='completed')).toBe(true);
  const update=events.find(e=>e.tool_name==='update_task_state');
  expect(update.task_revision).toBe(1);
  expect(update.result.data).toMatchObject({accepted:true,revision:2,invalid_fields:[]});
  const retrieval=events.filter(e=>['search_providers','get_provider_details'].includes(e.tool_name));
  expect(retrieval).toHaveLength(2);
  expect(retrieval.every(e=>e.task_revision===2)).toBe(true);
  const card=secondTurn.body.data.response.recommendations[0],facts=retrieval.flatMap(e=>e.result.evidence);
  expect(card.rationales.map(r=>[r.need_id,r.relation])).toEqual([['basic_service','possible_fit'],['sink_drip','insufficient_evidence']]);
  expect(card.service.description).toContain('[TEST]');
  expect(card.evidence_ids.length).toBeGreaterThan(0);
  expect(card.evidence_ids.every(id=>facts.some(f=>f.id===id))).toBe(true);
  const priorFacts=(await db.query(`SELECT result FROM ${S}.ai_tool_events WHERE turn_id=$1`,[firstTurn.body.data.turn_id])).rows.flatMap(e=>e.result.evidence);
  expect(card.evidence_ids.every(id=>!priorFacts.some(f=>f.id===id))).toBe(true);
  const savedResponse=saved.messages.find(message=>message.role==='assistant'&&message.turn_id===secondTurn.body.data.turn_id).response;
  expect(require('../src/ai-v3/schemas/public-response.schema').publicResponseSchema.parse(savedResponse)).toEqual(secondTurn.body.data.response);
  expect((await history(app,c.id,outsider)).status).toBe(404);
  expect(await businessCounts()).toEqual(before);
 });
 test('category change after details and before real final grounding cannot commit a stale recommendation',async()=>{
  const m=model('recommend');let raced=0;const app=await appFor(m,false,async()=>{raced++;await db.query(`UPDATE ${S}.categories SET is_active=false WHERE id=$1`,[parent]);});const c=await create(app),r=await send(app,c,first);expect(raced).toBe(1);expect(r.status).toBe(503);const h=(await history(app,c.id)).body.data;expect(h.state_revision).toBe(0);expect(h.messages.some(x=>x.role==='assistant')).toBe(false);
 });
 test('natural-language package reply commits current Pricing and exact statistics without another agent',async()=>{
  const m=model('pricing'),app=await appFor(m,true),c=await create(app),before=await businessCounts();
  const a=await send(app,c,'How much does a plumber usually charge in Synthetic City?',{pricing_response_version:'pricing-product-v2'});expect(a.status).toBe(200);expect(a.body.data.response.pricing.statistics).toBeNull();
  const h=(await history(app,c.id)).body.data,b=await send(app,h,'I mean a standard plumbing job, fixed price for one job.',{pricing_response_version:'pricing-product-v2'});expect(b.status).toBe(200);expect(b.body.data.response.pricing.statistics).toMatchObject({median_minor:'24000',lower_minor:'18000',upper_minor:'30000'});expect(m.calls.every(x=>!x.tools||x.tools.length===7)).toBe(true);expect((await history(app,c.id)).body.data.messages.at(-1).response).toEqual(b.body.data.response);expect(await businessCounts()).toEqual(before);
  const t=trace.filter(x=>x.text.startsWith('LOCK TABLE services')).at(-1).id;expect(trace.some(x=>x.id===t&&x.text.includes('INSERT INTO ai_messages')&&x.text.includes("'assistant'"))).toBe(true);
 });
 test('owned quote compares 300 to 240 with +60/+25% and no marketplace writes',async()=>{
  const m=model('quote'),app=await appFor(m,true),c=await create(app),before=await businessCounts();const r=await send(app,c,'Is the quote I received higher than comparable local listings?',{pricing_response_version:'pricing-product-v2',pricing_selection:{quote_id:quoteId},context:{category_id:category,location:{location_id:location,precision:'area_centre'}}});
  expect(r.status).toBe(200);expect(r.body.data.response.quotation.absolute_difference).toEqual({numerator:'6000',denominator:'1'});expect(r.body.data.response.quotation.percentage_difference).toEqual({numerator:'25',denominator:'1'});expect(await businessCounts()).toEqual(before);
 });
 test('category revocation before final Pricing source lock rejects the observed numeric result',async()=>{
  const m=model('pricing'),app=await appFor(m,true),c=await create(app);const a=await send(app,c,'How much does a plumber usually charge in Synthetic City?',{pricing_response_version:'pricing-product-v2'});expect(a.status).toBe(200);const h=(await history(app,c.id)).body.data;let raced=0;beforeLock=async()=>{raced++;await db.query(`UPDATE ${S}.categories SET is_active=false WHERE id=$1`,[parent]);};
  const r=await send(app,h,'I mean a standard plumbing job, fixed price for one job.',{pricing_response_version:'pricing-product-v2'});expect(raced).toBe(1);expect(r.status).toBe(503);const saved=(await history(app,c.id)).body.data;expect(saved.state_revision).toBe(h.state_revision);expect(saved.messages.filter(x=>x.role==='assistant')).toHaveLength(1);
 });
 test('real declaration ownership, separate Admin review and invalidation are enforced',async()=>{
  const svc=createDeclarationService({transaction});await expect(svc.get('service',services[0],providers[1].id)).rejects.toMatchObject({code:'PRICING_SOURCE_NOT_FOUND'});
  await db.query(`INSERT INTO ${S}.user_roles(user_id,role_id) SELECT $1,id FROM ${S}.roles WHERE code='admin'`,[providers[0].id]);const row=await svc.getReview('service',services[0],admin.id),body={declaration_id:row.declaration_id,expected_revision:row.source_revision,status:'verified',reference:'SYNTHETIC TEST REVIEW ONLY'};
  await expect(svc.review('service',services[0],providers[0].id,body)).rejects.toMatchObject({code:'PRICE_REVIEW_CONFLICT'});await svc.review('service',services[0],admin.id,body);expect((await svc.getReview('service',services[0],admin.id)).review_status).toBe('verified');
  await db.query(`UPDATE ${S}.services SET price_minor=price_minor+1 WHERE id=$1`,[services[0]]);expect((await svc.get('service',services[0],providers[0].id)).details).toBeNull();await db.query(`UPDATE ${S}.services SET price_minor=12000 WHERE id=$1`,[services[0]]);await confirm('service',services[0],providers[0]);
 });
 test('first Open submission records once, quote changes invalidate, and transaction rollback is real',async()=>{
  expect((await db.query(`SELECT count(*)::int n FROM ${S}.pricing_demand_events WHERE request_id=$1`,[requestId])).rows[0].n).toBe(1);await db.query(`UPDATE ${S}.service_requests SET status='cancelled' WHERE id=$1`,[requestId]);expect((await db.query(`SELECT count(*)::int n FROM ${S}.pricing_demand_events WHERE request_id=$1`,[requestId])).rows[0].n).toBe(1);
  const svc=createDeclarationService({transaction});await db.query(`UPDATE ${S}.quotes SET amount_minor=30001 WHERE id=$1`,[quoteId]);expect((await svc.get('quote',quoteId,providers[0].id)).details).toBeNull();
  const n=(await db.query(`SELECT count(*)::int n FROM ${S}.services`)).rows[0].n;await expect(transaction(async c=>{await c.query(`INSERT INTO services(provider_id,category_id,title,description,price_minor,currency) VALUES($1,$2,'[TEST] rolled back','[TEST] rollback fixture',100,'TRY')`,[providers[0].providerId,category]);throw Error('controlled rollback');})).rejects.toThrow('controlled rollback');expect((await db.query(`SELECT count(*)::int n FROM ${S}.services`)).rows[0].n).toBe(n);
 });
});
