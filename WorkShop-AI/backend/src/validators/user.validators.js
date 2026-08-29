const { z } = require('zod');

const phoneSchema = z
  .string()
  .trim()
  .min(7)
  .max(32)
  .regex(/^\+?[0-9 ()-]+$/, 'Phone contains unsupported characters.');

const updateCurrentUserBodySchema = z
  .object({
    displayName: z.string().trim().min(2).max(120).optional(),
    phone: phoneSchema.nullable().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one profile field.');

module.exports = { updateCurrentUserBodySchema };

