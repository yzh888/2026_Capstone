'use strict';
const {z}=require('zod');
const {basisSchema,scopeSchema,currencySchema,minorSchema}=require('./schemas');
const obj=shape=>z.object(shape).strict();
// No defaults infer the meaning of a legacy price. Every inclusion is explicit.
const declarationSchema=obj({schema_version:z.literal('provider-price-declaration-v1'),
  basis:basisSchema,scope:scopeSchema,currency:currencySchema});
const declarationInputSchema=obj({details:declarationSchema,expected_amount_minor:minorSchema,
  expected_revision:z.string().min(1).max(40)});
const reviewInputSchema=obj({declaration_id:z.string().uuid(),expected_revision:z.string().min(1).max(40),
  status:z.enum(['verified','rejected']),reference:z.string().trim().min(1).max(500)});
const selectionSchema=z.union([obj({service_id:z.string().uuid()}),obj({quote_id:z.string().uuid()}),obj({package_id:z.string().min(1).max(80)})]);
module.exports={declarationSchema,declarationInputSchema,reviewInputSchema,selectionSchema};
