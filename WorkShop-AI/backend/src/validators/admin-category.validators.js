const { z } = require('zod');
const {
  idParams,
  paginatedQuery,
  uuidSchema,
} = require('./common.validators');

const categoryNameSchema = z.string().trim().min(1).max(100);
const categorySlugSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

const adminCategoryListQuerySchema = paginatedQuery({
  active: z.enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  q: z.string().trim().min(1).max(200).optional(),
});

const adminCategoryParamsSchema = idParams('categoryId');

const createAdminCategoryBodySchema = z.object({
  name: categoryNameSchema,
  slug: categorySlugSchema,
  parentId: uuidSchema.nullable().optional(),
  isActive: z.boolean().optional(),
}).strict();

const updateAdminCategoryBodySchema = z.object({
  name: categoryNameSchema.optional(),
  parentId: uuidSchema.nullable().optional(),
  isActive: z.boolean().optional(),
}).strict().refine(
  (body) => Object.keys(body).length > 0,
  'Provide at least one category field.',
);

module.exports = {
  adminCategoryListQuerySchema,
  adminCategoryParamsSchema,
  createAdminCategoryBodySchema,
  updateAdminCategoryBodySchema,
};
