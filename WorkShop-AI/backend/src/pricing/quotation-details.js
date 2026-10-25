'use strict';
const {z}=require('zod');
const {comparisonSchema}=require('./quotation-comparison');
const {signedFractionSchema,fraction}=require('./observed-analytics');
const {formatMinor,roundHalfEven}=require('./primitives');
const obj=s=>z.object(s).strict();
function decimalPercent(v){
 const n=BigInt(v.numerator),a=n<0n?-n:n,d=BigInt(v.denominator);
 const value=roundHalfEven({n:a*100n,d}).toString().padStart(3,'0');
 return (n<0n?'-':n>0n?'+':'')+value.slice(0,-2)+'.'+value.slice(-2)+'%';
}
function quoteMessage(v){
 const q=v.comparison;
 if(q.status!=='compared')return null;
 const abs=v.absolute_difference,d=BigInt(abs.denominator);
 const amount=formatMinor(roundHalfEven({n:BigInt(abs.numerator),d}).toString(),q.currency.fraction_digits);
 return `Your current quotation is ${q.currency.code} ${formatMinor(q.amount_minor,q.currency.fraction_digits)}. It is ${v.median_relation} the provider-listed median. The absolute difference is ${q.currency.code} ${amount} (exactly ${abs.numerator}/${abs.denominator} minor units).`
  +(v.percentage_difference?' Percentage difference: '+decimalPercent(v.percentage_difference)+'.':' Percentage difference is unavailable because the median is zero.')
  +` The quotation is ${v.interval_position==='within'?'within':'outside ('+v.interval_position+')'} the observed middle-half interval. This does not establish market-wide fairness.`;
}
const quoteDetailsSchema=obj({comparison:comparisonSchema,
 absolute_difference:signedFractionSchema.nullable(),percentage_difference:signedFractionSchema.nullable(),
 median_relation:z.enum(['above','below','equal']).nullable(),interval_position:z.enum(['above','below','within']).nullable(),
 message:z.string().min(1).max(1000).nullable()}).superRefine((v,c)=>{
 const q=v.comparison,fail=()=>c.addIssue({code:'custom',message:'Invalid quotation details.'});
 if(q.status!=='compared'){
  if(v.absolute_difference||v.percentage_difference||v.median_relation||v.interval_position||v.message)fail();
 }else{
  const n=BigInt(q.difference_from_median.numerator),d=BigInt(q.difference_from_median.denominator),m=BigInt(q.reference_median_exact.numerator);
  if(!v.absolute_difference||JSON.stringify(v.absolute_difference)!==JSON.stringify(fraction(n<0n?-n:n,d))
    ||JSON.stringify(v.percentage_difference)!==JSON.stringify(m===0n?null:fraction(n*100n,m))
    ||v.median_relation!==(n<0n?'below':n>0n?'above':'equal')||!v.interval_position||v.message!==quoteMessage(v))fail();
 }
});
function quotationDetails(comparison,result){
 const value={comparison,absolute_difference:null,percentage_difference:null,median_relation:null,interval_position:null,message:null};
 if(comparison.status!=='compared')return quoteDetailsSchema.parse(value);
 const n=BigInt(comparison.difference_from_median.numerator),d=BigInt(comparison.difference_from_median.denominator),m=BigInt(comparison.reference_median_exact.numerator);
 const amount=BigInt(comparison.amount_minor),interval=result.statistics.reference_interval;
 const below=amount*BigInt(interval.lower.exact_minor.denominator)<BigInt(interval.lower.exact_minor.numerator);
 const above=amount*BigInt(interval.upper.exact_minor.denominator)>BigInt(interval.upper.exact_minor.numerator);
 Object.assign(value,{absolute_difference:fraction(n<0n?-n:n,d),percentage_difference:m===0n?null:fraction(n*100n,m),
  median_relation:n<0n?'below':n>0n?'above':'equal',interval_position:below?'below':above?'above':'within'});
 value.message=quoteMessage(value);return quoteDetailsSchema.parse(value);
}
module.exports={quotationDetails,quoteDetailsSchema};
