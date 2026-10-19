const { z } = require('zod');
const {
  idParams,
  paginatedQuery,
} = require('./common.validators');

const customerAccountStatusSchema = z.enum([
  'pending',
  'active',
  'suspended',
  'closed',
]);

const adminCustomerListQuerySchema = paginatedQuery({
  status: customerAccountStatusSchema.optional(),
  q: z.string().trim().min(1).max(200).optional(),
});

const adminCustomerParamsSchema = idParams('customerId');

const updateAdminCustomerStatusBodySchema = z
  .object({
    accountStatus: z.enum(['active', 'suspended']),
  })
  .strict();

module.exports = {
  adminCustomerListQuerySchema,
  adminCustomerParamsSchema,
  updateAdminCustomerStatusBodySchema,
};