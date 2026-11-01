const { z } = require('zod');
const { AppError } = require('../../utils/app-error');
const { PROVIDER_CAPABILITIES, providerIdSchema, modelIdSchema, reasoningEffortSchema, compatibleModelEffort } = require('./models');

const configSchema = z.object({
  AI_V3_ENABLED: z.enum(['true', 'false']).default('false'),
});

// Foundation startup does not instantiate the internal reference authority.
function getAiV3Config(values = process.env) {
  const result = configSchema.safeParse(values);
  if (!result.success) {
    return { enabled: false, valid: false, errorCode: 'AI_V3_INVALID_CONFIG' };
  }
  return Object.freeze({ enabled: result.data.AI_V3_ENABLED === 'true', valid: true });
}

function getAiV3ReferenceSecret(values = process.env) {
  const result = z.string().regex(/^[a-fA-F0-9]{64}$/).safeParse(values.AI_V3_REFERENCE_SECRET);
  if (!result.success) throw new Error('AI_V3_REFERENCE_SECRET must contain exactly 64 hexadecimal characters.');
  return Buffer.from(result.data, 'hex');
}

const runtimeSchema = z.object({
  AI_V3_PROVIDER: providerIdSchema.default('openai'),
  AI_V3_MODEL: modelIdSchema,
  AI_V3_BASE_URL: z.string().max(200).optional(),
  AI_V3_REASONING_EFFORT: reasoningEffortSchema.default('medium'),
  AI_V3_UNAVAILABLE_POLICY_ENABLED: z.enum(['true','false']).default('false'),
  AI_V3_TIMEOUT_MS: z.coerce.number().int().min(1000).max(45000).default(45000),
  AI_V3_MAX_TOOL_ROUNDS: z.coerce.number().int().min(1).max(12).default(8),
  AI_V3_MAX_TOOL_CALLS: z.coerce.number().int().min(1).max(20).default(20),
  AI_V3_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(256).max(8192).default(2048),
  AI_V3_REFERENCE_SECRET: z.string().regex(/^[a-fA-F0-9]{64}$/),
});
const credentialSchema = z.string().trim().min(1).max(512);
const secretNames = ['AI_V3_API_KEY', 'OPENROUTER_API_KEY', 'GROQ_API_KEY', 'AI_V3_REFERENCE_SECRET', 'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET', 'GOOGLE_CLIENT_SECRET', 'DB_PASSWORD'];
const internalRuntimeSchema = z.object({
  enabled: z.literal(true), valid: z.literal(true),
  provider: providerIdSchema.default('openai'),
  model: modelIdSchema, reasoningEffort: reasoningEffortSchema,
  unavailablePolicyEnabled: z.boolean().default(false),
  apiKey: credentialSchema, baseURL: z.string().max(200),
  timeoutMs: runtimeSchema.shape.AI_V3_TIMEOUT_MS,
  maxToolRounds: runtimeSchema.shape.AI_V3_MAX_TOOL_ROUNDS,
  maxToolCalls: runtimeSchema.shape.AI_V3_MAX_TOOL_CALLS,
  maxOutputTokens: runtimeSchema.shape.AI_V3_MAX_OUTPUT_TOKENS,
  referenceSecret: z.instanceof(Buffer).refine(value => value.length === 32),
}).refine(value => compatibleModelEffort(value.model, value.reasoningEffort, value.provider)
  && value.baseURL === PROVIDER_CAPABILITIES[value.provider].baseUrl);

function assertAiV3RuntimeConfig(config, values = process.env) {
  try {
    const result = internalRuntimeSchema.safeParse(config);
    if (!result.success) throw new Error('Invalid runtime.');
    const v = result.data;
    const secrets = [v.apiKey, v.referenceSecret.toString('hex'),
      ...secretNames.map(name => values[name]), ...secretNames.map(name => config[name])]
      .filter(value => typeof value === 'string' && value.trim().length);
    if (secrets.some(value => [v.model, v.provider].includes(value.trim().toLowerCase()))) throw new Error('Invalid runtime.');
    const otherSecrets = [v.apiKey, ...secretNames.filter(name => name !== 'AI_V3_REFERENCE_SECRET')
      .flatMap(name => [values[name], config[name]])].filter(value => typeof value === 'string' && value.trim().length);
    if (otherSecrets.some(value => value.trim().toLowerCase() === v.referenceSecret.toString('hex')
      || Buffer.from(value, 'utf8').equals(v.referenceSecret))) throw new Error('Invalid runtime.');
    // Detach validated fields from mutable caller objects before any model call/metadata.
    return Object.freeze({ ...v, referenceSecret: Buffer.from(v.referenceSecret) });
  } catch {
    throw new AppError(503, 'AI_V3_INVALID_CONFIG', 'AI V3 configuration is invalid.');
  }
}
function getAiV3RuntimeConfig(values = process.env) {
  const foundation = getAiV3Config(values);
  if (!foundation.valid || !foundation.enabled) return foundation;
  const result = runtimeSchema.safeParse(values);
  if (!result.success) return { enabled: true, valid: false, errorCode: 'AI_V3_INVALID_CONFIG' };
  const v = result.data;
  const referenceSecret = getAiV3ReferenceSecret(v);
  try {
    const capability = PROVIDER_CAPABILITIES[v.AI_V3_PROVIDER];
    if (v.AI_V3_BASE_URL !== undefined && v.AI_V3_BASE_URL !== capability.baseUrl) throw new Error('Invalid runtime.');
    return assertAiV3RuntimeConfig({ enabled: true, valid: true, provider: v.AI_V3_PROVIDER,
      apiKey: credentialSchema.parse(values[capability.credentialEnv]), model: v.AI_V3_MODEL,
      baseURL: capability.baseUrl, reasoningEffort: v.AI_V3_REASONING_EFFORT, timeoutMs: v.AI_V3_TIMEOUT_MS,
      maxToolRounds: v.AI_V3_MAX_TOOL_ROUNDS, maxToolCalls: v.AI_V3_MAX_TOOL_CALLS,
      maxOutputTokens: v.AI_V3_MAX_OUTPUT_TOKENS, referenceSecret,
      unavailablePolicyEnabled:v.AI_V3_UNAVAILABLE_POLICY_ENABLED==='true' }, values);
  } catch {
    return { enabled: true, valid: false, errorCode: 'AI_V3_INVALID_CONFIG' };
  }
}
module.exports = { getAiV3Config, getAiV3ReferenceSecret, getAiV3RuntimeConfig, assertAiV3RuntimeConfig };
