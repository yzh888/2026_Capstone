'use strict';
const {randomUUID}=require('node:crypto');
const {language,prepareLocationAuthority}=require('../src/ai-v3/services/location-authority.service');
const {initialTaskState}=require('../src/ai-v3/orchestration/conversation-state');
test('diagnostic observer receives fixed rule codes without changing parser output',()=>{
 const events=[],text='Please send a plumber to fix my sink near UnknownTown.';
 const observed=language(text,true,e=>events.push(e));expect(observed).toEqual(language(text,true));
 expect(events).toContainEqual(expect.objectContaining({uncertain:true,rule_codes:expect.arrayContaining(['UNPARSED_DESTINATION'])}));
 expect(JSON.stringify(events)).not.toContain('UnknownTown');expect(JSON.stringify(events)).not.toContain('sink');
});
test('observer exceptions never alter parsing',()=>{
 const text='The tap is leaking.';
 expect(language(text,true,()=>{throw Error('PRIVATE_SENTINEL');})).toEqual(language(text,true));
});
test('form override diagnostics expose before/after flags without coordinates or changing authority staging',async()=>{
 const before=initialTaskState(),turn={id:randomUUID(),sequence_no:1,body:'Use this service location',structured_content:{context:{location:{latitude:-33.813984,longitude:151.002666,label:'Parramatta, NSW, Australia',precision:'area_centre'}}}},events=[];
 const options={conversationId:randomUUID(),catalog:{matchingPlaceLabel:async()=>[]},client:{}};
 const result=await prepareLocationAuthority(before,turn,{...options,observer:e=>events.push(e)});
 expect(result).toEqual(await prepareLocationAuthority(before,turn,options));
 expect(events[0].uncertain).toBe(true);expect(events.at(-1)).toEqual(expect.objectContaining({uncertain:false,rule_codes:['CURRENT_STRUCTURED_FORM_CONFIRMATION_OVERRIDE']}));
 expect(JSON.stringify(events)).not.toMatch(/Parramatta|latitude|longitude|-33|151/);
});
