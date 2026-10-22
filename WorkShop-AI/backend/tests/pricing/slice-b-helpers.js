'use strict';

// Offline mocks ONLY. Relabelled policy fields below exercise production failure
// paths; they are neither an organizational approval nor genuine marketplace data.
const {base,clone,uuid,seal}=require('./helpers');
const {priceValueDigest}=require('../../src/pricing/primitives');
const {createPricingService}=require('../../src/pricing/pricing.service');
const now=base().as_of;
const revision='2026-10-19T12:00:00.000000Z';
function row(n=0) {
  return {service_id:uuid(100+n),provider_id:uuid(200+n),category_id:uuid(1),provider_user_id:uuid(400+n),
    price_minor:String((n+1)*100),currency:'TRY',service_active:true,category_active:true,account_active:true,
    has_provider_role:true,provider_operational:true,verification_status:'verified',
    service_updated_at:'2026-10-19T12:00:00.000Z',service_revision:revision,
    category_revision:revision,provider_revision:revision,account_revision:revision,
    area_overflow:false,areas:[{id:uuid(300+n),location_id:uuid(500+n),radius_km:'10.00',
      latitude:'41.000000',longitude:'29.000000',visibility:'public',owner_is_null:true,
      created_at:revision,location_revision:revision,covered:true}]};
}
function acquisition(rows=[row(0),row(1),row(2)],production=false) {
  return {acquisition_version:'pricing-source-read-v1',source_kind:production?'marketplace_schema':'offline_synthetic_fixture',rows};
}
function fixture(production=false) {
  const input=base();
  if(production){
    input.context.environment='production';input.context.source_population='marketplace_public_listings';
    input.context.comparison.binding_kind='trusted_structured_selection';
    input.policy.value.environment='production';input.policy.value.source_population='marketplace_public_listings';
    input.policy.value.approval.kind='backend_product_approved';
    input.policy.value.approval.reference='OFFLINE MOCK ONLY, NOT ORGANIZATIONAL APPROVAL';
  }
  return seal(input);
}
function harness({production=false,rows,metadata=true}={}) {
  const input=fixture(production),runtime={deadline_at:'2026-10-20T00:00:05.000Z'},client={query:jest.fn()};
  const contextProvider={resolve:jest.fn(async()=>clone(input.context))};
  const policyRegistry={lookup:jest.fn(async()=>clone(input.policy))};
  const repository={sourceKind:production?'marketplace_schema':'offline_synthetic_fixture',
    readCohort:jest.fn(async()=>acquisition(rows,production))};
  const syntheticMetadataProvider={resolve:jest.fn(async({row:source,source_record_version})=>{
    const comparison=input.context.comparison;
    return {population:'synthetic_fixture',source_record_version,basis:clone(comparison.basis),scope:clone(comparison.scope),
      metadata_binding:comparison.binding_ref,price_verified_at:'2026-10-19T12:00:00.000Z',
      verified_value_digest:priceValueDigest({amount_minor:source.price_minor,currency:comparison.currency,
        basis:comparison.basis,scope:comparison.scope})};
  })};
  const dependencies={environment:production?'production':'synthetic_test',clock:()=>now,
    contextProvider,policyRegistry,repository,...(!production&&metadata?{syntheticMetadataProvider}:{})};
  const run=(binding={binding_ref:input.context.context_hash})=>createPricingService(dependencies).analyze(binding,client,runtime);
  return {input,dependencies,contextProvider,policyRegistry,repository,syntheticMetadataProvider,client,runtime,run};
}
module.exports={row,acquisition,fixture,harness,now,revision};
