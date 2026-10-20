const { z } = require('zod');
const { currencySchema } = require('./common.validators');

const adminFinancialQuerySchema = z
  .object({
    days: z.enum(['7', '30', '90']).default('30').transform(Number),
    currency: currencySchema,
  })
  .strict();

module.exports = { adminFinancialQuerySchema };
