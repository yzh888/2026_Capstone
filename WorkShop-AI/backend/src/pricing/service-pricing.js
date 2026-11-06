'use strict';

const { z } = require('zod');
const { currencyFractionDigits } = require('../utils/currency');

const inclusionInputSchema = z.object({
  labor: z.boolean(),
  materials: z.boolean(),
  tax: z.boolean(),
  travel: z.boolean(),
}).strict();

const servicePricingInputSchema = z.object({
  priceKind: z.enum(['fixed', 'rate', 'starting']),
  unit: z.enum(['job', 'hour', 'item', 'square_metre']),
  inclusions: inclusionInputSchema,
}).strict().superRefine((value, context) => {
  const valid = value.priceKind === 'rate'
    ? value.unit !== 'job'
    : value.unit === 'job';
  if (!valid) {
    context.addIssue({
      code: 'custom',
      path: ['unit'],
      message: 'Fixed and starting prices use job; rates use hour, item or square_metre.',
    });
  }
});

const DEFAULT_SERVICE_PRICING = Object.freeze({
  priceKind: 'fixed',
  unit: 'job',
  inclusions: Object.freeze({ labor: true, materials: false, tax: true, travel: true }),
});

function key(value) {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 60) || 'category';
}

function declarationDetails(category, currency, input) {
  const pricing = servicePricingInputSchema.parse(input);
  const inclusion = (included) => included ? 'included' : 'excluded';
  return {
    schema_version: 'provider-price-declaration-v1',
    currency: {
      code: currency,
      fraction_digits: currencyFractionDigits(currency),
      registry_version: 'workshop-ai-currencies-v1',
    },
    basis: {
      price_kind: pricing.priceKind,
      unit: pricing.unit,
      quantity: '1',
    },
    scope: {
      scope_key: `${key(category.slug)}.standard-visit`,
      scope_version: 'pilot-2026s2-v1',
      label: `${category.name} - standard visit`.slice(0, 160),
      terms_key: 'workshop-ai.standard-terms',
      terms_version: 'pilot-2026s2-v1',
      inclusions: {
        labor: inclusion(pricing.inclusions.labor),
        materials: inclusion(pricing.inclusions.materials),
        tax: inclusion(pricing.inclusions.tax),
        travel: inclusion(pricing.inclusions.travel),
      },
    },
  };
}

module.exports = {
  DEFAULT_SERVICE_PRICING,
  declarationDetails,
  servicePricingInputSchema,
};
