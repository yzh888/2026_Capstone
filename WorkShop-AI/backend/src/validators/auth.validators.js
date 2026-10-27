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

const mfaChallengeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const totpCodeSchema = z.string().regex(/^[0-9]{6}$/);
const recoveryCodeSchema = z.string().regex(
  /^(?:[0-9A-Fa-f]{32}|[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{8}){3})$/,
);

const mfaSetupBodySchema = z.object({}).strict().default({});
const mfaEnableBodySchema = z.object({ code: totpCodeSchema }).strict();
const mfaVerifyBodySchema = z.object({
  mfaChallenge: mfaChallengeSchema,
  code: totpCodeSchema,
}).strict();
const mfaRecoveryBodySchema = z.object({
  mfaChallenge: mfaChallengeSchema,
  recoveryCode: recoveryCodeSchema,
}).strict();
const mfaAdminSetupBodySchema = z.object({
  mfaChallenge: mfaChallengeSchema,
}).strict();
const mfaManagementBodySchema = z.object({
  factor: z.discriminatedUnion('type', [
    z.object({ type: z.literal('totp'), code: totpCodeSchema }).strict(),
    z.object({ type: z.literal('recovery'), code: recoveryCodeSchema }).strict(),
  ]),
}).strict();

module.exports = {
  mfaAdminSetupBodySchema,
  mfaEnableBodySchema,
  mfaManagementBodySchema,
  mfaRecoveryBodySchema,
  mfaSetupBodySchema,
  mfaVerifyBodySchema,
  loginBodySchema,
  refreshTokenBodySchema,
  registerBodySchema,
  googleMobileBodySchema
};

