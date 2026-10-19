const { z } = require('zod');
const {
  idParams,
  paginatedQuery,
  uuidSchema,
} = require('./common.validators');

const adminServiceListQuerySchema = paginatedQuery({
  providerId: uuidSchema.optional(),
  status: z.enum(['draft', 'active', 'inactive', 'archived']).optional(),
  q: z.string().trim().min(1).max(200).optional(),
});

const adminServiceParamsSchema = idParams('serviceId');

const removeAdminServiceBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();

module.exports = {
  adminServiceListQuerySchema,
  adminServiceParamsSchema,
  removeAdminServiceBodySchema,
};
