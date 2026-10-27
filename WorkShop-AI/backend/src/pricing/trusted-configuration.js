'use strict';
const {z}=require('zod');
const {policySchema}=require('./schemas');
const {declarationSchema}=require('./declaration-contract');
const {digest,canonicalStringify}=require('./primitives');
const same=(a,b)=>canonicalStringify(a)===canonicalStringify(b);
const obj=shape=>z.object(shape).strict();
const configurationV3Schema=obj({
  configuration_version:z.literal('pricing-source-configuration-v3'),
  catalogue_version:z.string().min(1).max(80),
  policy:policySchema,
  packages:z.array(obj({id:z.string().min(1).max(80),category_id:z.string().uuid(),details:declarationSchema})).min(1).max(256),
  allowed_provenance:z.array(z.enum(['provider_declared','independently_verified'])).min(1).max(2),
  source_registry:z.array(obj({declaration_id:z.string().uuid(),source_revision:z.string().min(1).max(40),
    declaration_digest:z.string().regex(/^[a-f0-9]{64}$/)})).min(1).max(256).optional(),
}).superRefine((v,ctx)=>{
  if(new Set(v.packages.map(p=>p.id)).size!==v.packages.length
    ||new Set(v.allowed_provenance).size!==v.allowed_provenance.length
    ||v.packages.some(p=>!v.policy.currencies.some(c=>same(c,p.details.currency)))
    ||v.policy.approval.kind!==(v.policy.environment==='production'?'backend_product_approved':'test_only')
    ||v.policy.source_population!==(v.policy.environment==='production'?'marketplace_public_listings':'synthetic_fixture')
    ||v.source_registry&&new Set(v.source_registry.map(s=>s.declaration_id+':'+s.source_revision)).size!==v.source_registry.length)
    ctx.addIssue({code:'custom',message:'Invalid trusted configuration binding.'});
});
function configurationFor(raw,context,now){
  const config=configurationV3Schema.parse(raw),p=config.policy;
  if(context.environment!==p.environment||context.source_population!==p.source_population
    ||now<p.valid_from||now>=p.valid_until||now<p.approval.approved_at)throw Error('Pricing policy unavailable or expired.');
  return config;
}
function legacyConfiguration(config){
  return {policy:{state:'approved',value:config.policy},allowed_provenance:config.allowed_provenance,
    packages:config.packages.map(p=>p.details)};
}
const configurationDigest=config=>digest(configurationV3Schema.parse(config));
// The same immutable declaration identity is used for current and historical
// admission. Public counts or a policy digest do not attest data provenance.
function declarationIdentity(d,category){return digest({declaration_id:d.declaration_id,
 source_revision:d.declared_revision??d.source_revision,amount_minor:d.declared_amount_minor??d.amount_minor,
 currency:d.declared_currency??d.currency,category_id:category,details:d.details,
 confirmed_by:d.confirmed_by,confirmed_at:d.confirmed_at,review_status:d.review_status,
 reviewed_by:d.reviewed_by,reviewed_at:d.reviewed_at});}
function admittedDeclaration(config,d,category){return !config.source_registry||config.source_registry.some(s=>
 s.declaration_id===d.declaration_id&&s.source_revision===(d.declared_revision??d.source_revision)
 &&s.declaration_digest===declarationIdentity(d,category));}
module.exports={configurationV3Schema,configurationFor,legacyConfiguration,configurationDigest,same,declarationIdentity,admittedDeclaration};
