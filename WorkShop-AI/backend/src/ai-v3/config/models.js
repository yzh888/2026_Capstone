const { z } = require('zod');

// One MVP capability policy shared by configuration and operational metadata.
const MODEL_CAPABILITIES = Object.freeze({
  'gpt-6-luna': Object.freeze({ reasoningEfforts: Object.freeze(['none', 'low', 'medium', 'high', 'xhigh', 'max']) }),
  'gpt-6.1-sol': Object.freeze({ reasoningEfforts: Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']) }),
  'gpt-6-astra': Object.freeze({ reasoningEfforts: Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']) }),
});
const historicalOpenRouterModels = Object.freeze({
  'nvidia/nemotron-3-super-120b-a12b:free': Object.freeze({ reasoningEfforts: Object.freeze(['low']) }),
});
const referenceDemoModels = Object.freeze({
  'openai/gpt-oss-120b': Object.freeze({ reasoningEfforts: Object.freeze(['low']) }),
});
const REFERENCE_DEMO_SELECTION = Object.freeze({ provider: 'groq', model: 'openai/gpt-oss-120b' });
// Provider policy is server-owned. Extending this registry is a reviewed handover
// change, never an arbitrary environment URL/model or a permanent business router.
const PROVIDER_CAPABILITIES = Object.freeze({
  openai: Object.freeze({ provider: 'openai', baseUrl: 'https://api.openai.com/v1',
    credentialEnv: 'AI_V3_API_KEY', supportedModels: MODEL_CAPABILITIES,
    supportsStore: true, supportsInclude: true, supportsPreviousResponseId: true,
    supportsTruncation: true, requiresExplicitReplay: true, supportsStrictTerminalSchema: true,
    supportsEncryptedReasoning: true, requiresSplitToolAndTerminalMode: false,
    trustsParallelToolCalls: true }),
  openrouter: Object.freeze({ provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1',
    credentialEnv: 'OPENROUTER_API_KEY', supportedModels: historicalOpenRouterModels,
    supportsStore: true, supportsInclude: false, supportsPreviousResponseId: false,
    supportsTruncation: false, requiresExplicitReplay: true, supportsStrictTerminalSchema: true,
    supportsEncryptedReasoning: false, requiresSplitToolAndTerminalMode: true,
    trustsParallelToolCalls: false }),
  groq: Object.freeze({ provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1',
    outputBudgets: Object.freeze({ tool: 512, terminal: 512 }),
    credentialEnv: 'GROQ_API_KEY', supportedModels: referenceDemoModels,
    supportsStore: false, supportsInclude: false, supportsPreviousResponseId: false,
    supportsTruncation: false, supportsPrompt: false, supportsPromptCacheKey: false,
    supportsSafetyIdentifier: false, requiresExplicitReplay: true, supportsStrictTerminalSchema: true,
    supportsEncryptedReasoning: false, requiresSplitToolAndTerminalMode: true,
    trustsParallelToolCalls: false }),
});
const providerIdSchema = z.enum(Object.keys(PROVIDER_CAPABILITIES));
const modelIdSchema = z.enum(Object.values(PROVIDER_CAPABILITIES).flatMap(value => Object.keys(value.supportedModels)));
const reasoningEffortSchema = z.enum([...new Set(Object.values(MODEL_CAPABILITIES).flatMap(v => v.reasoningEfforts))]);
function compatibleModelEffort(model, effort, provider = 'openai') {
  const models = PROVIDER_CAPABILITIES[provider]?.supportedModels;
  return !!models && Object.hasOwn(models, model) && models[model].reasoningEfforts.includes(effort);
}
module.exports = { MODEL_CAPABILITIES, PROVIDER_CAPABILITIES, REFERENCE_DEMO_SELECTION, providerIdSchema,
  modelIdSchema, reasoningEffortSchema, compatibleModelEffort };
