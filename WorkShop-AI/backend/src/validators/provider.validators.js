const { z } = require('zod');
const { paginatedQuery, uuidSchema } = require('./common.validators');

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

const nullableBusinessText = (maxLength) =>
  z.string().trim().min(1).max(maxLength).nullable();

const putProviderBusinessDetailsBodySchema = z
  .object({
    entityType: z.enum([
      'individual',
      'legal_entity',
    ]),
    commercialStatus: z.enum([
      'non_merchant',
      'esnaf',
      'tacir',
    ]),
    legalName: nullableBusinessText(200),
    tradeName: nullableBusinessText(200),
    registeredBrandName: nullableBusinessText(200),
    taxOffice: nullableBusinessText(160),
    taxNumber: nullableBusinessText(32),
    mersisNumber: z
      .string()
      .regex(/^[0-9]{16}$/, 'MERSIS number must contain 16 digits.')
      .nullable(),
    kepAddress: nullableBusinessText(320),
    registeredLocationId: uuidSchema.nullable(),
  })
  .strict();

module.exports = {
  createProviderBodySchema,
  providerListQuerySchema,
  providerParamsSchema,
  putProviderBusinessDetailsBodySchema,
  updateProviderBodySchema,
};