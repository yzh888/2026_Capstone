const { z } = require('zod');
const {
  idParams,
  paginatedQuery,
} = require('./common.validators');

const operationalStatusSchema = z.enum([
  'active',
  'suspended',
]);

const verificationStatusSchema = z.enum([
  'unverified',
  'pending',
  'verified',
  'rejected',
  'suspended',
]);

const accountStatusSchema = z.enum([
  'pending',
  'active',
  'suspended',
  'closed',
]);

const adminProviderListQuerySchema = paginatedQuery({
  operationalStatus: operationalStatusSchema.optional(),
  verificationStatus: verificationStatusSchema.optional(),
  accountStatus: accountStatusSchema.optional(),
  q: z.string().trim().min(1).max(200).optional(),
});

const adminProviderParamsSchema = idParams('providerId');

const updateAdminProviderStatusBodySchema = z
  .object({
    operationalStatus: operationalStatusSchema,
  })
  .strict();

module.exports = {
  adminProviderListQuerySchema,
  adminProviderParamsSchema,
  updateAdminProviderStatusBodySchema,
};