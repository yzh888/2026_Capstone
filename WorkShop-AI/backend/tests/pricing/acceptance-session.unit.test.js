'use strict';
const express=require('express'),request=require('supertest');
jest.mock('../../src/middleware/authenticate',()=>({authenticate:(req,_res,next)=>{
 const id=req.get('Authorization');if(!id)return next(Object.assign(Error(),{statusCode:401}));
 req.auth={userId:id,roles:['customer']};next();
}}));
const {installAcceptanceGuard}=require('./acceptance-session.cjs');
function app(capability){
 const web=express();web.use(express.json());
 installAcceptanceGuard(web,{composition:{pricingCapabilities:async()=>capability},customerId:'approved',database:'pricing_product_abcd1234',marker:'pricing-synthetic:abcd1234'});
 const invoke=jest.fn((_req,res)=>res.json({permitted:true}));
 web.post('/api/v1/ai-v3/conversations/:id/messages',invoke);
 return {web,invoke};
}
test.each([null,{enabled:false},{enabled:true,response_version:'pricing-product-v1'}])('current missing/disabled/wrong-version capability rejects before execution: %j',async capability=>{
 const {web,invoke}=app(capability);const r=await request(web).post('/api/v1/ai-v3/conversations/new/messages').set('Authorization','approved').send({pricing_response_version:'pricing-product-v2'});
 expect(r.status).toBe(403);expect(invoke).not.toHaveBeenCalled();
});
test('unavailable capability fails closed',async()=>{
 const web=express();web.use(express.json());const invoke=jest.fn();
 installAcceptanceGuard(web,{composition:{pricingCapabilities:async()=>{throw Error();}},customerId:'approved',database:'pricing_product_abcd1234',marker:'pricing-synthetic:abcd1234'});
 web.post('/api/v1/ai-v3/conversations/:id/messages',invoke);
 expect((await request(web).post('/api/v1/ai-v3/conversations/existing/messages').set('Authorization','approved').send({pricing_response_version:'pricing-product-v2'})).status).toBe(503);
 expect(invoke).not.toHaveBeenCalled();
});
test('missing authentication rejects before execution',async()=>{
 const {web,invoke}=app({enabled:true,response_version:'pricing-product-v2'});
 expect((await request(web).post('/api/v1/ai-v3/conversations/existing/messages').send({pricing_response_version:'pricing-product-v2'})).status).toBe(401);
 expect(invoke).not.toHaveBeenCalled();
});
