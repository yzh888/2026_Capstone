'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {createFileSink}=require('../src/ai-v3/observability/file-sink');
const {createEvents}=require('../src/ai-v3/observability/events');
const {createReasoningLoop}=require('../src/ai-v3/orchestration/reasoning-loop');
const {getAiV3RuntimeConfig}=require('../src/ai-v3/config/env');
const {initialTaskState}=require('../src/ai-v3/orchestration/conversation-state');
const {prepareLocationAuthority}=require('../src/ai-v3/services/location-authority.service');
const trace={conversation_id:randomUUID(),turn_id:randomUUID(),client_request_id:randomUUID()};
const terminal={event:'ai_v3.terminal_decision_received',...trace,terminal_status:'clarification',decision_branch:'native',decision_source:'model_terminal',clarification_missing_fields:['location_ref'],selected_service_ids:[],public_reason_codes:[]};
const config=getAiV3RuntimeConfig({AI_V3_ENABLED:'true',AI_V3_MODEL:'gpt-6-luna',AI_V3_REASONING_EFFORT:'medium',AI_V3_API_KEY:'unused-scripted-transport',AI_V3_REFERENCE_SECRET:'ab'.repeat(32)});
const directories=[];
function options(){const directory=fs.mkdtempSync(path.join(process.env.V3_DIAGNOSTIC_TEST_DIRECTORY||os.tmpdir(),'obs-failure-'));directories.push(directory);return {directory,filename:'terminal.jsonl',mode:'scripted_replay'};}
async function run(sink){const decision={status:'clarification',clarification:{question:'Which city or district is this service needed in?',missing_fields:['location_ref'],options:[]},recommendations:[]};
 const execute=createReasoningLoop({config,dispatcher:{},...(sink?{emit:createEvents(sink)}:{}),
  client:{createResponse:async()=>({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(decision)}]}]})},
  getContext:async()=>({state:initialTaskState(),turn:{client_request_id:trace.client_request_id,structured_content:{context:null}},modelContext:{}})});
 const result=await execute({scope:trace,deadline:new Date(Date.now()+45000),signal:new AbortController().signal});return {decision:result.decision,state:result.state};}
afterEach(()=>{jest.restoreAllMocks();for(const d of directories.splice(0))fs.rmSync(d,{recursive:true,force:true});});
test.each(['ENOSPC','EACCES','EBADF'])('write %s cannot fail a normal turn and disables subsequent writes',async code=>{
 const sink=createFileSink(options()),baseline=await run();const writer=jest.spyOn(fs,'writeSync').mockImplementation(()=>{throw Object.assign(new Error('PRIVATE_SENTINEL'),{code});});
 try{await expect(run(sink)).resolves.toEqual(baseline);expect(sink.status()).toMatchObject({failed:true,written:0});expect(writer).toHaveBeenCalledTimes(1);expect(()=>sink(terminal)).not.toThrow();expect(writer).toHaveBeenCalledTimes(1);}finally{writer.mockRestore();sink.close();}
});
test.each([['realpathSync','ENOENT'],['openSync','EACCES'],['openSync','ENOSPC']])('initialization %s %s yields a disabled sink',async(method,code)=>{
 const opts=options(),baseline=await run();const io=jest.spyOn(fs,method).mockImplementation(()=>{throw Object.assign(new Error('PRIVATE_SENTINEL'),{code});});let sink;
 try{expect(()=>{sink=createFileSink(opts);}).not.toThrow();}finally{io.mockRestore();}
 expect(sink.status()).toMatchObject({failed:true,written:0});await expect(run(sink)).resolves.toEqual(baseline);expect(()=>sink.close()).not.toThrow();
});
test('close failure is contained and repeated close does not touch the descriptor',()=>{
 const sink=createFileSink(options()),original=fs.closeSync;let fd;const closer=jest.spyOn(fs,'closeSync').mockImplementation(value=>{fd=value;throw Object.assign(new Error('PRIVATE_SENTINEL'),{code:'EBADF'});});
 try{expect(()=>sink.close()).not.toThrow();expect(sink.status()).toMatchObject({closed:true,failed:true});expect(()=>sink.close()).not.toThrow();expect(closer).toHaveBeenCalledTimes(1);}finally{closer.mockRestore();if(fd!==undefined)original(fd);}
});
test('short writes complete one valid JSON record before counting it',()=>{
 const sink=createFileSink(options()),original=fs.writeSync;const writer=jest.spyOn(fs,'writeSync').mockImplementation((fd,buffer,offset,length)=>original(fd,buffer,offset,Math.min(7,length)));
 try{sink(terminal);expect(sink.status()).toMatchObject({written:1,failed:false});expect(JSON.parse(fs.readFileSync(sink.file,'utf8'))).toMatchObject({client_request_id:trace.client_request_id,terminal_status:'clarification'});}finally{writer.mockRestore();sink.close();}
});
test('zero-byte write disables the sink without spinning or failing a turn',async()=>{
 const sink=createFileSink(options()),baseline=await run(),writer=jest.spyOn(fs,'writeSync').mockReturnValue(0);
 try{await expect(run(sink)).resolves.toEqual(baseline);expect(writer).toHaveBeenCalledTimes(1);expect(sink.status()).toMatchObject({written:0,failed:true});}finally{writer.mockRestore();sink.close();}
});
test('failure after a partial write never counts or appends another record',()=>{
 const sink=createFileSink(options()),original=fs.writeSync;
 const writer=jest.spyOn(fs,'writeSync').mockImplementationOnce((fd,buffer,offset)=>original(fd,buffer,offset,7))
  .mockImplementation(()=>{throw Object.assign(new Error('PRIVATE_SENTINEL'),{code:'ENOSPC'});});
 try{expect(()=>sink(terminal)).not.toThrow();expect(sink.status()).toMatchObject({written:0,failed:true});
  const partial=fs.readFileSync(sink.file);expect(partial.length).toBe(7);sink(terminal);
  expect(writer).toHaveBeenCalledTimes(2);expect(fs.readFileSync(sink.file)).toEqual(partial);
 }finally{writer.mockRestore();sink.close();}
});
test('disabled file logging performs no file operations and preserves default turn behavior',async()=>{
 const open=jest.spyOn(fs,'openSync'),write=jest.spyOn(fs,'writeSync');await expect(run()).resolves.toMatchObject({decision:{status:'clarification'}});expect(open).not.toHaveBeenCalled();expect(write).not.toHaveBeenCalled();
});
test('a throwing custom event logger cannot fail the turn',async()=>{const baseline=await run();await expect(run(()=>{throw Error('PRIVATE_SENTINEL');})).resolves.toEqual(baseline);});
test('direct sink calls strip secrets, text and reasoning while preserving safe terminal correlation',()=>{
 const sink=createFileSink(options());try{sink({...terminal,prompt:'PRIVATE_SENTINEL',api_key:'PRIVATE_SENTINEL',jwt:'PRIVATE_SENTINEL',cookie:'PRIVATE_SENTINEL',authorization:'PRIVATE_SENTINEL',body:'PRIVATE_SENTINEL',reasoning:{content:'PRIVATE_SENTINEL'},context:{token:'PRIVATE_SENTINEL'}});
 const raw=fs.readFileSync(sink.file,'utf8');expect(raw).not.toContain('PRIVATE_SENTINEL');expect(JSON.parse(raw)).toMatchObject(terminal);}finally{sink.close();}
});
test('actual parser observer records fixed rule codes through the file allowlist without changing authority',async()=>{
 const sink=createFileSink(options()),emit=createEvents(sink),state=initialTaskState(),turn={id:trace.turn_id,sequence_no:1,body:'Use this service location',structured_content:{context:{location:{latitude:-33.813984,longitude:151.002666,label:'PRIVATE_SENTINEL',precision:'area_centre'}}}},opts={conversationId:trace.conversation_id,catalog:{matchingPlaceLabel:async()=>[]},client:{}};
 try{const result=await prepareLocationAuthority(state,turn,{...opts,observer:e=>emit('location_parser_observed',{...trace,...e})});expect(result).toEqual(await prepareLocationAuthority(state,turn,opts));
 const raw=fs.readFileSync(sink.file,'utf8'),rows=raw.trim().split('\n').map(JSON.parse);expect(rows.map(e=>e.rule_codes)).toEqual([['UNRECOGNIZED_LOCATION_INSTRUCTION'],['CURRENT_STRUCTURED_FORM_CONFIRMATION_OVERRIDE']]);expect(rows[1]).toMatchObject({client_request_id:trace.client_request_id,uncertain:false});expect(raw).not.toMatch(/PRIVATE_SENTINEL|latitude|longitude|-33\.813/);
 emit('location_parser_observed',{...trace,rule_codes:['PRIVATE_SENTINEL']});expect(sink.status().written).toBe(2);}finally{sink.close();}
});
