const { z } = require('zod');

const portfolioProviderParamsSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

const portfolioItemParamsSchema = z
  .object({
    id: z.string().uuid(),
    itemId: z.string().uuid(),
  })
  .strict();

// multipart/form-data sends every field as a string, and an untouched input
// arrives as '' rather than being absent. Treat '' as "not provided" so an
// empty optional field is not rejected as an invalid UUID or number.
const optionalField = (schema) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const createPortfolioItemBodySchema = z
  .object({
    caption: optionalField(z.string().trim().min(1).max(500)),
    serviceId: optionalField(z.string().uuid()),
    sortOrder: optionalField(z.coerce.number().int().min(0).max(9999)),
  })
  .strict();

const listPortfolioQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

module.exports = {
  createPortfolioItemBodySchema,
  listPortfolioQuerySchema,
  portfolioItemParamsSchema,
  portfolioProviderParamsSchema,
};
