const { z } = require('zod');

const suggestionQuerySchema = z
  .object({
    q: z
      .string()
      .trim()
      .min(
        3,
        'Enter at least 3 characters.',
      )
      .max(200),
    // service_area returns only administrative areas usable as a service area.
    scope: z.enum(['service_area']).optional(),
  })
  .strict();

module.exports = {
  suggestionQuerySchema,
};