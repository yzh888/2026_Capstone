'use strict';

const { outcomeSchema, boundedCall } = require('../../pricing/source-contract');
const { instantSchema } = require('../../pricing/schemas');
const { canonicalStringify } = require('../../pricing/primitives');
const { modelArguments,observation,PricingStageError } = require('./pricing-stage.contract');

// Internal adapter only. The staging dispatcher supplies owned, validated context.
// Neither this handler nor its observation is registered in the live V3 runtime.
async function getMarketPriceInsights(args,ctx) {
  if (!modelArguments.safeParse(args).success) throw new PricingStageError('INVALID_TOOL_ARGUMENTS');
  const started=instantSchema.parse(ctx.clock());
  const outcome=outcomeSchema.parse(await boundedCall(()=>ctx.pricingService.analyze(
    {binding_ref:ctx.binding.binding_ref},ctx.client,
    {deadline_at:ctx.deadline_at,signal:ctx.signal}),ctx));
  if (outcome.kind==='unavailable') return observation('unavailable',{code:outcome.result.code});
  const c=ctx.binding.context, comparison=c.comparison;
  const expected={categories:c.categories.map(({id,label})=>({id,label})),geography:c.geography?.summary??null,
    comparison:comparison?{currency:comparison.currency,basis:comparison.basis,scope:comparison.scope}:null};
  if (canonicalStringify(outcome.result.context)!==canonicalStringify(expected)
    || outcome.result.data_source.population!==c.source_population
    || outcome.result.computed_at<started || outcome.result.computed_at>instantSchema.parse(ctx.clock())
    || outcome.result.expires_at<=instantSchema.parse(ctx.clock())
    || canonicalStringify(outcome.private_manifest.context_snapshot)!==canonicalStringify(c)) {
    throw new PricingStageError('PRICING_SOURCE_INVALID');
  }
  // The acquisition receipt is checked only as the Slice B service contract.
  // It is NOT aggregate evidence. Do not mint selectors, facts or persist results.
  // This explicit projection discards receipt/source rows and all monetary values.
  return observation('analysis',{result:outcome.result});
}
module.exports={getMarketPriceInsights};
