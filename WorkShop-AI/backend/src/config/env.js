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
});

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
  };
}

function isGeoapifyConfigured() {
  return Boolean(
    process.env.GEOAPIFY_API_KEY,
  );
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

module.exports = {
  getAuthConfig,
  getDatabaseConfig,
  getGeoapifyConfig,
  isGeoapifyConfigured,
  getGoogleConfig,
  isGoogleConfigured,
  serverConfig,
};

