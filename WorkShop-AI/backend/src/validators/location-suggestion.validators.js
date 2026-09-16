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
  })
  .strict();

module.exports = {
  suggestionQuerySchema,
};