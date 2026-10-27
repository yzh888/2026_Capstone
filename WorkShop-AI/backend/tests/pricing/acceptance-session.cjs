'use strict';
// Explicit local synthetic launcher only. Every message requires seven-tool
// admission; browser markers never decide whether server enforcement applies.
const assert=require('node:assert/strict'),express=require('express');
const {authenticate}=require('../../src/middleware/authenticate');
const {requireRole}=require('../../src/middleware/require-role');
function installAcceptanceGuard(web,{composition,customerId,database,marker}){
 assert.equal(process.env.NODE_ENV,'test');assert.match(database,/^pricing_product_[a-f0-9]{8}$/);
 assert.equal(marker,'pricing-synthetic:'+database.slice(-8));
 const gate=express.Router();gate.use(authenticate,requireRole('customer'));
 gate.use(async(req,res,next)=>{
  try{
   const capability=await composition.pricingCapabilities(req.auth.userId);
   if(req.auth.userId!==customerId||!capability?.enabled||capability.response_version!=='pricing-product-v2')
    return res.status(403).json({error:{code:'PRICING_ACCEPTANCE_REQUIRED',message:'Open the approved Pricing test session before sending. No model request was made.'}});
   if(req.pricingAcceptanceVerification)return res.set('Cache-Control','no-store').json({verified:true,customer_id:customerId,response_version:capability.response_version});
   if(req.body?.pricing_response_version!=='pricing-product-v2'||req.get('X-Workshop-Pricing-Acceptance')&&req.get('X-Workshop-Pricing-Acceptance')!=='pricing-product-v2')
    return res.status(403).json({error:{code:'PRICING_ACCEPTANCE_REQUIRED',message:'Pricing v2 verification is required before this test submission. No model request was made.'}});
   next();
  }catch{res.status(503).json({error:{code:'PRICING_ACCEPTANCE_UNAVAILABLE',message:'Pricing test verification is unavailable. No model request was made.'}});}
 });
 gate.use((error,_req,res,_next)=>res.status([401,403].includes(error.statusCode)?error.statusCode:503)
  .json({error:{code:'PRICING_ACCEPTANCE_REQUIRED',message:'Sign into the approved Pricing test session before sending. No model request was made.'}}));
 web.use('/api/v1',(req,res,next)=>{
  const verify=req.method==='POST'&&/^\/pricing-acceptance\/verify\/?$/iu.test(req.path);
  const message=req.method==='POST'&&/^\/ai-v3\/conversations\/[^/]+\/messages\/?$/iu.test(req.path);
  if(verify){req.pricingAcceptanceVerification=true;return gate(req,res,next);}
  if(message)return gate(req,res,next);
  next();
 });
}
module.exports={installAcceptanceGuard};
