const { z } = require('zod');

const emailSchema = z
  .string()
  .trim()
  .email('Enter a valid email address.')
  .max(320)
  .transform((email) => email.toLowerCase());

const passwordSchema = z
  .string()
  .min(12, 'Password must contain at least 12 characters.')
  .max(128, 'Password must contain at most 128 characters.');

const registerBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: emailSchema,
    password: passwordSchema,
  })
  .strict();

const loginBodySchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1).max(128),
  })
  .strict();

const refreshTokenBodySchema = z
  .object({
    refreshToken: z.string().min(1).max(4096),
  })
  .strict();

const googleMobileBodySchema = z
  .object({
    idToken: z.string().min(100).max(10000),
})
.strict();

module.exports = {
  loginBodySchema,
  refreshTokenBodySchema,
  registerBodySchema,
  googleMobileBodySchema
};

