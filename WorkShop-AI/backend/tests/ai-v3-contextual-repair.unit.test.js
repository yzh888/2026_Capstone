const {randomUUID}=require('node:crypto');
const {fixture}=require('./helpers/v3-context-fixtures');
const {createReasoningLoop}=require('../src/ai-v3/orchestration/reasoning-loop');
const {getAiV3RuntimeConfig}=require('../src/ai-v3/config/env');
const {modelTaskView}=require('../src/ai-v3/llm/model-task-view');
const {taskFields}=require('../src/ai-v3/schemas/task-state.schema');
const generic={status:'clarification',clarification:{question:'What specific requirements do you have?',missing_fields:['needs'],options:[]},recommendations:[]};
const unavailable={status:'unavailable',clarification:null,recommendations:[]};
function output(decision){return {status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(decision)}]}]};}
function call(task){return {status:'completed',output:[{type:'function_call',name:'update_task_state',call_id:randomUUID(),arguments:JSON.stringify({task})}]};}
function harness(){
  const f=fixture(),proposed=f.proposal(),events=[];
  const client={createResponse:jest.fn()},dispatcher={dispatch:jest.fn()};
  let dispatchCount=0;
  dispatcher.dispatch.mockImplementation(async(_name,args)=>{
    dispatchCount++;
    // Replay the recorded rejected proposal as a synthetic observation. The
    // correction uses the real binder and trusted validator, not an auto-commit.
    const result=dispatchCount===1?{data:{accepted:false,revision:1,task_state:structuredClone(f.state),invalid_fields:['needs'],missing_fields:[],field_status:taskFields.map(field=>({field,status:f.state.metadata.field_status[field]}))}}:await f.update(args.task);
    if(result.workingState){f.state=result.workingState;f.ctx.state=f.state;f.ctx.scope.task_revision=f.state.metadata.revision;}
    const observed=new Date().toISOString();return {tool_event_id:randomUUID(),tool_name:'update_task_state',tool_version:'ai-v3-tools-v1',status:'ok',task_revision:1,observed_at:observed,expires_at:new Date(Date.parse(observed)+300000).toISOString(),data:result.data,evidence:[],error:null};
  });
  const config=getAiV3RuntimeConfig({AI_V3_ENABLED:'true',AI_V3_PROVIDER:'openai',AI_V3_MODEL:'gpt-6-luna',AI_V3_API_KEY:'synthetic-key-never-sent',AI_V3_REFERENCE_SECRET:'ab'.repeat(32)});
  const run=createReasoningLoop({client,dispatcher,config,getContext:async()=>({state:structuredClone(f.state),turn:f.ctx.turn,modelContext:{working_task:modelTaskView(f.state),current_user:{text:f.ctx.turn.body,trusted_input_context:{form:null,reference:null}},missing_fields:[]}}),emit:(name,data)=>events.push({name,data})});
  return {f,proposed,client,dispatcher,events,run:()=>run({scope:{...f.ctx.scope},deadline:new Date(Date.now()+30000),signal:new AbortController().signal})};
}
test('RED exact supplied symptom: generic clarification yields to the one offered semantic repair',async()=>{
  const h=harness();
  h.client.createResponse.mockResolvedValueOnce(call(h.proposed)).mockResolvedValueOnce(output(generic)).mockResolvedValueOnce(call(h.proposed)).mockResolvedValueOnce(output(unavailable));
  const result=await h.run();
  expect(result.decision.status).toBe('unavailable');expect(result.state.metadata.revision).toBe(2);expect(result.state.needs.map(n=>n.id)).toEqual(['basic_service','leak_when_off']);
  expect(h.dispatcher.dispatch).toHaveBeenCalledTimes(2);expect(h.client.createResponse).toHaveBeenCalledTimes(4);
  const repairRequest=h.client.createResponse.mock.calls[2][0];expect(repairRequest.mode).toBe('tool');
  const feedback=repairRequest.input.filter(x=>x.role==='user').map(x=>{try{return JSON.parse(x.content);}catch{return null;}}).filter(Boolean);
  expect(feedback).toContainEqual(expect.objectContaining({type:'semantic_task_repair',invalid_fields:['needs']}));
  expect(feedback).toContainEqual(expect.objectContaining({type:'needs_clarification_repair',attempts_remaining:1}));
});
test('RED repeated generic question cannot create an unbounded model or tool loop',async()=>{
  const h=harness();h.client.createResponse.mockResolvedValueOnce(call(h.proposed)).mockResolvedValue(output(generic));
  await expect(h.run()).rejects.toMatchObject({code:'SEMANTIC_TASK_REPAIR_REQUIRED'});
  expect(h.client.createResponse).toHaveBeenCalledTimes(3);expect(h.dispatcher.dispatch).toHaveBeenCalledTimes(1);expect(h.f.state.metadata.revision).toBe(1);
});
test('allows genuinely unresolved needs clarification when the proposal has unsupported detail',async()=>{
  const h=harness();h.proposed.needs[1].description='unprovided specialist requirement';
  h.client.createResponse.mockResolvedValueOnce(call(h.proposed)).mockResolvedValueOnce(output(generic));
  expect((await h.run()).decision.status).toBe('clarification');expect(h.dispatcher.dispatch).toHaveBeenCalledTimes(1);expect(h.client.createResponse).toHaveBeenCalledTimes(2);
});
test('does not block a different material task question or force a recommendation',async()=>{
  const h=harness(),decision={status:'clarification',clarification:{question:'Which of the locations you mentioned should I use?',missing_fields:['location_ref'],options:[]},recommendations:[]};
  h.client.createResponse.mockResolvedValueOnce(call(h.proposed)).mockResolvedValueOnce(output(decision));
  expect((await h.run()).decision.clarification.question).toBe(decision.clarification.question);expect(h.client.createResponse).toHaveBeenCalledTimes(2);
});
test('an unsuccessful single correction cannot grant another tool budget or publish the same generic question',async()=>{
  const h=harness(),bad=structuredClone(h.proposed);bad.needs.push({id:'unsupported',importance:'preference',description:'never provided'});
  h.client.createResponse.mockResolvedValueOnce(call(h.proposed)).mockResolvedValueOnce(output(generic)).mockResolvedValueOnce(call(bad)).mockResolvedValueOnce(output(generic));
  await expect(h.run()).rejects.toMatchObject({code:'SEMANTIC_TASK_REPAIR_REQUIRED'});
  expect(h.client.createResponse).toHaveBeenCalledTimes(4);expect(h.dispatcher.dispatch).toHaveBeenCalledTimes(2);expect(h.f.state.metadata.revision).toBe(1);
});
test('a genuine affirmative with no detail may receive the requirements detail question',async()=>{
  const h=harness();h.f.ctx.turn.body='Yes';h.f.state.metadata.pending_clarification={assistant_message_id:randomUUID(),missing_fields:['needs'],question:'Are there any specific requirements for the work?'};
  h.client.createResponse.mockResolvedValueOnce(call(h.proposed)).mockResolvedValueOnce(output(generic));
  expect((await h.run()).decision.clarification.question).toBe(generic.clarification.question);expect(h.client.createResponse).toHaveBeenCalledTimes(2);
});
