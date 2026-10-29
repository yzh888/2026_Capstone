const path = require('node:path');
const dotenv = require('dotenv');
const { z } = require('zod');

dotenv.config({
  path: [
    path.resolve(__dirname, '../../.env'),
    path.resolve(__dirname, '../../../.env'),
  ],
  quiet: true,
});

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  // Where the browser is sent after an OAuth round trip completes.
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),

  // AI
  AI_SERVICE_URL: z
    .string()
    .url()
    .default('http://127.0.0.1:8000'),

  AI_SERVICE_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(100)
    .max(30_000)
    .default(10_000),

  // Booking: a confirmed booking can only be cancelled at least this many
  // hours before it starts. 0 disables the rule.
  BOOKING_CANCEL_CUTOFF_HOURS: z.coerce.number().min(0).max(720).default(24),
  // Booking: for this many minutes after booking, the customer may still cancel
  // a confirmed booking even inside the cutoff. 0 disables the grace period.
  BOOKING_CANCEL_GRACE_MINUTES: z.coerce.number().min(0).max(1440).default(60),
});

const databaseEnvSchema = z.object({
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().min(1).max(65535),
  DB_NAME: z.string().min(1),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().min(1),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  DB_SCHEMA: z.string().regex(/^[a-z_][a-z0-9_]*$/).default('public'),
});

const jwtDurationSchema = z.string().regex(/^\d+[smhd]$/, 'Use a duration such as 15m or 7d.');
const jwtSecretSchema = z
  .string()
  .min(32, 'Must contain at least 32 characters.')
  .refine((value) => !value.startsWith('replace_'), 'Replace the example placeholder.');

const authEnvSchema = z.object({
  JWT_ACCESS_SECRET: jwtSecretSchema,
  JWT_REFRESH_SECRET: jwtSecretSchema,
  JWT_ACCESS_EXPIRES_IN: jwtDurationSchema.default('15m'),
  JWT_REFRESH_EXPIRES_IN: jwtDurationSchema.default('7d'),
});

// Application-level encryption of sensitive text columns. Exactly 32 random
// bytes in canonical Base64. Generate with:
//   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
const fieldEncryptionEnvSchema = z.object({
  FIELD_ENCRYPTION_KEY: z
    .string({ error: 'Field encryption key is not configured.' })
    .regex(/^[A-Za-z0-9+/]{43}=$/, 'Use Base64 encoding of exactly 32 random bytes.')
    .refine(
      (value) => Buffer.from(value, 'base64').toString('base64') === value,
      'Use canonical Base64 encoding.',
    ),
  FIELD_ENCRYPTION_KEY_ID: z
    .string({ error: 'Field encryption key ID is not configured.' })
    .regex(/^[A-Za-z0-9_-]{1,64}$/, 'Use 1-64 letters, digits, underscores or hyphens.'),
});

const googleEnvSchema = z.object({
  GOOGLE_CLIENT_ID: z.string().min(1, 'Google client ID is not configured.'),
  GOOGLE_CLIENT_SECRET: z.string().min(1, 'Google client secret is not configured.'),
  GOOGLE_REDIRECT_URI: z
    .string()
    .url()
    .default('http://localhost:3001/api/v1/auth/google/callback'),
});

const geoapifyEnvSchema = z.object({
  GEOAPIFY_API_KEY: z
    .string()
    .min(1, 'Geoapify API key is not configured.'),

  GEOAPIFY_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(500)
    .max(15_000)
    .default(5000),

  GEOAPIFY_COUNTRY_CODES: z
    .string()
    .trim()
    .regex(
      /^(?:[A-Za-z]{2}(?:,[A-Za-z]{2})*)?$/,
      'Use comma-separated two-letter country codes.',
    )
    .default(''),

  LOCATION_SELECTION_TOKEN_SECRET: z
    .string()
    .min(
      32,
      'Location selection token secret must contain at least 32 characters.',
    )
    .refine(
      (value) => !value.startsWith('replace_'),
      'Replace the example placeholder.',
    ),

  LOCATION_SELECTION_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(3600)
    .default(900),
});

// Only read when REVIEW_ANALYSIS_ENABLED=true. Endpoint, threshold and policy
// version have no defaults on purpose.
const reviewAnalysisEnvSchema = z
  .object({
    REVIEW_ANALYSIS_SERVICE_URL: z.string().url({ protocol: /^https?$/, error: 'Use an http or https URL.' }),
    REVIEW_ANALYSIS_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(10_000),
    REVIEW_ANALYSIS_RISK_THRESHOLD: z.string().trim().min(1).pipe(z.coerce.number().min(0).max(1)),
    REVIEW_ANALYSIS_RISK_POLICY_VERSION: z.string().trim().min(1).max(50),
    REVIEW_ANALYSIS_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).max(3_600_000).default(30_000),
    REVIEW_ANALYSIS_BATCH_SIZE: z.coerce.number().int().min(1).max(20).default(5),
    REVIEW_ANALYSIS_LEASE_MS: z.coerce.number().int().min(10_000).max(3_600_000).default(120_000),
  })
  .refine(
    (values) => values.REVIEW_ANALYSIS_LEASE_MS >= values.REVIEW_ANALYSIS_TIMEOUT_MS + 5000,
    { path: ['REVIEW_ANALYSIS_LEASE_MS'], message: 'Must be at least the timeout plus 5000 ms.' },
  );

// Only read when PUSH_NOTIFICATIONS_ENABLED=true.
const pushEnvSchema = z
  .object({
    EXPO_ACCESS_TOKEN: z.string().trim().optional().default(''),
    PUSH_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30_000).default(10_000),
    PUSH_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).max(3_600_000).default(10_000),
    PUSH_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(50),
    PUSH_LEASE_MS: z.coerce.number().int().min(10_000).max(3_600_000).default(60_000),
    PUSH_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
    PUSH_RETRY_BASE_MS: z.coerce.number().int().min(1000).max(3_600_000).default(30_000),
    PUSH_RECEIPT_DELAY_MS: z.coerce.number().int().min(1000).max(86_400_000).default(15 * 60 * 1000),
    PUSH_MAX_RECEIPT_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(4),
  })
  .refine(
    (values) => values.PUSH_LEASE_MS >= values.PUSH_REQUEST_TIMEOUT_MS + 5000,
    { path: ['PUSH_LEASE_MS'], message: 'Must be at least the timeout plus 5000 ms.' },
  );

function isPushEnabled() {
  return process.env.PUSH_NOTIFICATIONS_ENABLED === 'true';
}

function getPushConfig() {
  const parsed = parseOrThrow(pushEnvSchema, process.env, 'Push notifications');
  return {
    accessToken: parsed.EXPO_ACCESS_TOKEN || null,
    timeoutMs: parsed.PUSH_REQUEST_TIMEOUT_MS,
    pollIntervalMs: parsed.PUSH_POLL_INTERVAL_MS,
    batchSize: parsed.PUSH_BATCH_SIZE,
    leaseMs: parsed.PUSH_LEASE_MS,
    maxAttempts: parsed.PUSH_MAX_ATTEMPTS,
    retryBaseMs: parsed.PUSH_RETRY_BASE_MS,
    receiptDelayMs: parsed.PUSH_RECEIPT_DELAY_MS,
    maxReceiptAttempts: parsed.PUSH_MAX_RECEIPT_ATTEMPTS,
  };
}

function isReviewAnalysisEnabled() {
  return process.env.REVIEW_ANALYSIS_ENABLED === 'true';
}

function getReviewAnalysisConfig() {
  const parsed = parseOrThrow(reviewAnalysisEnvSchema, process.env, 'Review analysis');
  return {
    serviceUrl: parsed.REVIEW_ANALYSIS_SERVICE_URL,
    timeoutMs: parsed.REVIEW_ANALYSIS_TIMEOUT_MS,
    riskThreshold: parsed.REVIEW_ANALYSIS_RISK_THRESHOLD,
    riskPolicyVersion: parsed.REVIEW_ANALYSIS_RISK_POLICY_VERSION,
    pollIntervalMs: parsed.REVIEW_ANALYSIS_POLL_INTERVAL_MS,
    batchSize: parsed.REVIEW_ANALYSIS_BATCH_SIZE,
    leaseMs: parsed.REVIEW_ANALYSIS_LEASE_MS,
  };
}

function getGoogleConfig() {
  const parsed = parseOrThrow(googleEnvSchema, process.env, 'Google OAuth');
  return {
    clientId: parsed.GOOGLE_CLIENT_ID,
    clientSecret: parsed.GOOGLE_CLIENT_SECRET,
    redirectUri: parsed.GOOGLE_REDIRECT_URI,
  };
}

function getGeoapifyConfig() {
  const parsed = parseOrThrow(
    geoapifyEnvSchema,
    process.env,
    'Geoapify',
  );

  return {
    apiKey: parsed.GEOAPIFY_API_KEY,
    timeoutMs:
      parsed.GEOAPIFY_TIMEOUT_MS,
    countryCodes:
      parsed.GEOAPIFY_COUNTRY_CODES
        .toLowerCase(),
    selectionTokenSecret:
      parsed.LOCATION_SELECTION_TOKEN_SECRET,
    selectionTokenTtlSeconds:
      parsed.LOCATION_SELECTION_TOKEN_TTL_SECONDS,
  };
}

function isGeoapifyConfigured() {
  return Boolean(
    process.env.GEOAPIFY_API_KEY
    && process.env.LOCATION_SELECTION_TOKEN_SECRET,
  );
}

// Stripe sandbox. All three keys are optional: without STRIPE_SECRET_KEY the
// Stripe endpoints answer 503 STRIPE_NOT_CONFIGURED and the mock payment flow
// keeps working. Never commit real keys; use sk_test_/pk_test_ values only.
const stripeEnvSchema = z.object({
  STRIPE_SECRET_KEY: z
    .string()
    .regex(/^sk_(test|live)_/, 'Must start with sk_test_ or sk_live_.'),
  STRIPE_PUBLISHABLE_KEY: z
    .string()
    .regex(/^pk_(test|live)_/, 'Must start with pk_test_ or pk_live_.')
    .optional()
    .or(z.literal('')),
  STRIPE_WEBHOOK_SECRET: z
    .string()
    .regex(/^whsec_/, 'Must start with whsec_.')
    .optional()
    .or(z.literal('')),
});

function isStripeConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

function getStripeConfig() {
  const parsed = parseOrThrow(stripeEnvSchema, process.env, 'Stripe');
  return {
    secretKey: parsed.STRIPE_SECRET_KEY,
    publishableKey: parsed.STRIPE_PUBLISHABLE_KEY || null,
    webhookSecret: parsed.STRIPE_WEBHOOK_SECRET || null,
    testMode: parsed.STRIPE_SECRET_KEY.startsWith('sk_test_'),
  };
}

function isGoogleConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function formatZodError(error) {
  return error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

function parseOrThrow(schema, values, label) {
  const result = schema.safeParse(values);

  if (!result.success) {
    throw new Error(`${label} configuration is invalid: ${formatZodError(result.error)}`);
  }

  return result.data;
}

const parsedServerEnv = parseOrThrow(serverEnvSchema, process.env, 'Server');

const serverConfig = Object.freeze({
  nodeEnv: parsedServerEnv.NODE_ENV,
  port: parsedServerEnv.PORT,
  frontendUrl: parsedServerEnv.FRONTEND_URL.replace(/\/+$/, ''),
  corsOrigins: parsedServerEnv.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
    
  //AI
  aiServiceUrl: parsedServerEnv.AI_SERVICE_URL.replace(/\/+$/, ''),
  aiServiceTimeoutMs: parsedServerEnv.AI_SERVICE_TIMEOUT_MS,

  // Booking
  bookingCancelCutoffHours: parsedServerEnv.BOOKING_CANCEL_CUTOFF_HOURS,
  bookingCancelGraceMinutes: parsedServerEnv.BOOKING_CANCEL_GRACE_MINUTES,
});

function getDatabaseConfig() {
  const parsedDatabaseEnv = parseOrThrow(databaseEnvSchema, process.env, 'Database');

  const config = {
    host: parsedDatabaseEnv.DB_HOST,
    port: parsedDatabaseEnv.DB_PORT,
    database: parsedDatabaseEnv.DB_NAME,
    user: parsedDatabaseEnv.DB_USER,
    password: parsedDatabaseEnv.DB_PASSWORD,
    max: parsedDatabaseEnv.DB_POOL_MAX,
  };

  if (parsedDatabaseEnv.DB_SCHEMA !== 'public') {
    config.options = `-c search_path=${parsedDatabaseEnv.DB_SCHEMA},public`;
  }

  return config;
}

function getDatabaseSchema() {
  return parseOrThrow(databaseEnvSchema, process.env, 'Database').DB_SCHEMA;
}

function getAuthConfig() {
  const parsedAuthEnv = parseOrThrow(authEnvSchema, process.env, 'Authentication');

  if (parsedAuthEnv.JWT_ACCESS_SECRET === parsedAuthEnv.JWT_REFRESH_SECRET) {
    throw new Error('Authentication configuration is invalid: JWT secrets must be different.');
  }

  return {
    accessSecret: parsedAuthEnv.JWT_ACCESS_SECRET,
    accessExpiresIn: parsedAuthEnv.JWT_ACCESS_EXPIRES_IN,
    refreshSecret: parsedAuthEnv.JWT_REFRESH_SECRET,
    refreshExpiresIn: parsedAuthEnv.JWT_REFRESH_EXPIRES_IN,
  };
}

let cachedFieldEncryption = null;

// Parsed lazily and cached per raw value, so tests can set the key before use
// and the server can still validate it once at startup.
function getFieldEncryptionConfig() {
  const rawKey = process.env.FIELD_ENCRYPTION_KEY;
  const rawKeyId = process.env.FIELD_ENCRYPTION_KEY_ID;
  if (
    cachedFieldEncryption
    && cachedFieldEncryption.rawKey === rawKey
    && cachedFieldEncryption.rawKeyId === rawKeyId
  ) {
    return cachedFieldEncryption.config;
  }

  const parsed = parseOrThrow(fieldEncryptionEnvSchema, process.env, 'Field encryption');
  if (
    parsed.FIELD_ENCRYPTION_KEY === process.env.JWT_ACCESS_SECRET
    || parsed.FIELD_ENCRYPTION_KEY === process.env.JWT_REFRESH_SECRET
  ) {
    throw new Error('Field encryption configuration is invalid: the key must differ from JWT secrets.');
  }

  const config = Object.freeze({
    key: Buffer.from(parsed.FIELD_ENCRYPTION_KEY, 'base64'),
    keyId: parsed.FIELD_ENCRYPTION_KEY_ID,
  });
  cachedFieldEncryption = { rawKey, rawKeyId, config };
  return config;
}

module.exports = {
  getAuthConfig,
  getDatabaseConfig,
  getDatabaseSchema,
  getFieldEncryptionConfig,
  getGeoapifyConfig,
  isGeoapifyConfigured,
  getGoogleConfig,
  getPushConfig,
  getReviewAnalysisConfig,
  getStripeConfig,
  isGoogleConfigured,
  isPushEnabled,
  isReviewAnalysisEnabled,
  isStripeConfigured,
  serverConfig,
};
