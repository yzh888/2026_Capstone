'use strict';
const {z}=require('zod');
const {readSource,currentDeclaration}=require('./declaration.repository');
const {minorSchema,currencySchema,exactMinorSchema}=require('./schemas');
const {canonicalStringify,formatMinor}=require('./primitives');
const obj=shape=>z.object(shape).strict();
const signed=z.string().regex(/^-?(0|[1-9][0-9]{0,20})$/).refine(v=>v!=='-0');
function comparisonMessage(v){return `Your current quotation is ${v.currency.code} ${formatMinor(v.amount_minor,v.currency.fraction_digits)}. The signed difference from the provider-listed median is ${v.difference_from_median.numerator}/${v.difference_from_median.denominator} minor units. This is a listing comparison, not an overpriced or fairness verdict.`;}
const comparisonSchema=z.discriminatedUnion('status',[
  obj({status:z.literal('not_requested')}),
  obj({status:z.literal('cannot_compare'),reason:z.enum(['UNKNOWN_QUOTE_TERMS','QUOTE_NOT_CURRENT','CONTEXT_MISMATCH','REFERENCE_UNAVAILABLE'])}),
  obj({status:z.literal('compared'),quote_id:z.string().uuid(),amount_minor:minorSchema,currency:currencySchema,
    reference_median_exact:exactMinorSchema,
    difference_from_median:obj({numerator:signed,denominator:z.string().regex(/^[1-8]$/)}),
    claim:z.literal('difference_from_provider_listed_reference_not_fairness_verdict'),message:z.string().max(600)}),
]).superRefine((v,ctx)=>{if(v.status==='compared'&&(v.message!==comparisonMessage(v)
  ||BigInt(v.difference_from_median.numerator)!==BigInt(v.amount_minor)*BigInt(v.reference_median_exact.denominator)-BigInt(v.reference_median_exact.numerator)
  ||v.difference_from_median.denominator!==v.reference_median_exact.denominator))ctx.addIssue({code:'custom',message:'Invalid exact quotation comparison.'});});
async function compareOwnedQuotation({quoteId,userId,context,result,client,now,reader=readSource,policy}){
  if(!quoteId)return {status:'not_requested'};
  const row=await reader('quote',quoteId,userId,client,{lock:true}),details=currentDeclaration(row);
  const cannot=reason=>({status:'cannot_compare',reason});
  if(row.status!=='pending'||row.request_currency&&row.request_currency!==row.currency
    ||['cancelled','closed','booked'].includes(row.request_status)
    ||row.expires_at&&new Date(row.expires_at).toISOString()<=now)return cannot('QUOTE_NOT_CURRENT');
  if(!details||row.review_status==='rejected'||row.confirmed_by!==undefined&&row.confirmed_by!==row.provider_user_id)
    return cannot('UNKNOWN_QUOTE_TERMS');
  if(policy&&(!require('./schemas').instantSchema.safeParse(row.confirmed_at).success
    ||row.confirmed_at>now||Date.parse(now)-Date.parse(row.confirmed_at)>=policy.max_price_age_seconds*1000))
    return cannot('UNKNOWN_QUOTE_TERMS');
  if(row.service_eligible===false)return cannot('CONTEXT_MISMATCH');
  const target=context.comparison;
  if(!target||row.category_id!==target.category_id||row.currency!==target.currency.code
    ||canonicalStringify({currency:details.currency,basis:details.basis,scope:details.scope})!==canonicalStringify({currency:target.currency,basis:target.basis,scope:target.scope})
    ||context.geography?.summary.input_precision!=='area_centre'||context.geography.location_ref==null)return cannot('CONTEXT_MISMATCH');
  // A quote is tied to its request's exact location. A nearby user point cannot
  // silently stand in for that private job address.
  if(context.geography.source_version!==require('./primitives').digest({location_id:row.location_id}))return cannot('CONTEXT_MISMATCH');
  if(result.status!=='ok'||result.expires_at<=now)return cannot('REFERENCE_UNAVAILABLE');
  const median=result.statistics.median.exact_minor,d=BigInt(median.denominator),n=BigInt(row.amount_minor)*d-BigInt(median.numerator);
  const value={status:'compared',quote_id:quoteId,amount_minor:row.amount_minor,currency:details.currency,
    reference_median_exact:median,
    difference_from_median:{numerator:n.toString(),denominator:d.toString()},
    claim:'difference_from_provider_listed_reference_not_fairness_verdict',
    message:''};value.message=comparisonMessage(value);return comparisonSchema.parse(value);
}
module.exports={comparisonSchema,compareOwnedQuotation};
