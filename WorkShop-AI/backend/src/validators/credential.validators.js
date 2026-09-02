const { z } = require('zod');
const {
  dateSchema,
  paginatedQuery,
  uuidSchema,
} = require('./common.validators');

const optionalMultipart = (schema) =>
  z.preprocess(
    (value) => (value === '' ? undefined : value),
    schema.optional(),
  );

const optionalMultipartBoolean = z.preprocess((value) => {
  if (value === '' || value === undefined) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}, z.boolean().optional());

const credentialProviderParamsSchema = z
  .object({
    providerId: uuidSchema,
  })
  .strict();

const credentialItemParamsSchema = z
  .object({
    providerId: uuidSchema,
    credentialId: uuidSchema,
  })
  .strict();

const createCredentialBodySchema = z
  .object({
    categoryId: optionalMultipart(uuidSchema),
    credentialTypeCode: z.string().trim().min(1).max(64),
    credentialName: optionalMultipart(
      z.string().trim().min(1).max(160),
    ),
    issuer: optionalMultipart(
      z.string().trim().min(1).max(160),
    ),
    credentialNumber: optionalMultipart(
      z.string().trim().min(1).max(200),
    ),
    issueDate: optionalMultipart(dateSchema),
    expiryDate: optionalMultipart(dateSchema),
    isPublic: optionalMultipartBoolean,
  })
  .strict()
  .refine(
    (body) =>
      !body.issueDate ||
      !body.expiryDate ||
      body.expiryDate >= body.issueDate,
    'Expiry date must not be earlier than issue date.',
  );

const updateCredentialBodySchema = z
  .object({
    categoryId: uuidSchema.nullable().optional(),
    credentialName: z.string().trim().min(1).max(160).nullable().optional(),
    issuer: z.string().trim().min(1).max(160).nullable().optional(),
    credentialNumber: z.string().trim().min(1).max(200).nullable().optional(),
    issueDate: dateSchema.nullable().optional(),
    expiryDate: dateSchema.nullable().optional(),
    isPublic: z.boolean().optional(),
  })
  .strict()
  .refine(
    (body) => Object.keys(body).length > 0,
    'Provide at least one credential field.',
  );

const credentialListQuerySchema = paginatedQuery();

module.exports = {
  createCredentialBodySchema,
  credentialItemParamsSchema,
  credentialListQuerySchema,
  credentialProviderParamsSchema,
  updateCredentialBodySchema,
};