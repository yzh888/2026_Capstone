const { z } = require('zod');
const { paginatedQuery } = require('./common.validators');
const profileDescriptionSchema = z.string().trim().min(1).max(2000).nullable();

const createProviderBodySchema = z
  .object({
    businessName: z.string().trim().min(2).max(160),
    profileDescription: profileDescriptionSchema.optional(),
    experienceYears: z.number().int().min(0).max(100).optional(),
  })
  .strict();

const updateProviderBodySchema = z
  .object({
    businessName: z.string().trim().min(2).max(160).optional(),
    profileDescription: profileDescriptionSchema.optional(),
    experienceYears: z.number().int().min(0).max(100).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one provider field.');

const providerParamsSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

const verificationStatusSchema = z.enum([
  'unverified',
  'pending',
  'verified',
  'rejected',
  'suspended',
]);

const providerListQuerySchema = paginatedQuery({
  verificationStatus: verificationStatusSchema.optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
});

module.exports = {
  createProviderBodySchema,
  providerListQuerySchema,
  providerParamsSchema,
  updateProviderBodySchema,
};

