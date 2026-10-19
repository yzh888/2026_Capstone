const { z } = require('zod');

const adminAnalyticsQuerySchema = z
  .object({
    days: z.enum(['7', '30', '90']).default('30').transform(Number),
  })
  .strict();

module.exports = { adminAnalyticsQuerySchema };
