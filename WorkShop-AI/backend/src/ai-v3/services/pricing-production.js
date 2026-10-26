'use strict';
const {createAuthorityRegistry}=require('../../pricing/authority-registry');
const {createPricingMarketplace}=require('./pricing-marketplace');
// Called by normal Backend startup; creates no transport, pool or model client.
function createProductionPricing({values=process.env,transaction,clock=()=>new Date().toISOString()}={}){
 if(values.AI_V3_PRICING_ENABLED!=='true')return null;
 const providers=createAuthorityRegistry({instanceId:values.AI_V3_PRICING_INSTANCE_ID,clock});
 const composition=createPricingMarketplace({enabled:true,mode:'authorized_pilot',transaction,clock,...providers,authorityRegistry:providers});
 return {...composition,async pricingCapabilities(userId){
  try{await composition.transaction(client=>providers.load({user_id:userId},client));
   return {enabled:true,response_version:'pricing-product-v2',environment:'approved_pilot'};
  }catch{return {enabled:false,response_version:'pricing-product-v2',environment:'synthetic_development_only'};}
 }};
}
module.exports={createProductionPricing};
