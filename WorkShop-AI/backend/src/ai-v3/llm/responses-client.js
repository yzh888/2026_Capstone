const OpenAI = require('openai');
const { AppError } = require('../../utils/app-error');
const { assertAiV3RuntimeConfig } = require('../config/env');
const { PROVIDER_CAPABILITIES } = require('../config/models');
const { sdkFailureSchema } = require('../schemas/sdk-failure.schema');
function classifySdkFailure(error, aborted) {
  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599 ? error.status : null;
  const timeout = aborted || error instanceof OpenAI.APIConnectionTimeoutError || error instanceof OpenAI.APIUserAbortError
    || error?.name === 'APIConnectionTimeoutError' || error?.name === 'AbortError';
  const category = timeout ? 'timeout' : status === 401 ? 'authentication' : status === 403 ? 'permission'
    : status === 429 ? 'rate_limit' : status >= 500 ? 'upstream' : status !== null ? 'invalid_request'
    : error instanceof OpenAI.APIConnectionError || error?.name === 'APIConnectionError' ? 'connection' : 'unknown';
  return sdkFailureSchema.parse({ category, http_status: status, timeout });
}
function createResponsesClient(config, { sdk } = {}) {
  config = assertAiV3RuntimeConfig(config);
  const capability = PROVIDER_CAPABILITIES[config.provider];
  const client = sdk || new OpenAI({ apiKey: config.apiKey, baseURL: config.baseURL,
    maxRetries: 0, timeout: config.timeoutMs, logLevel: 'off' });
  return Object.freeze({
    async createResponse({ input, tools, outputSchema, instructions, signal, remainingMs, mode = 'tool' }) {
      if (signal.aborted || remainingMs < 1) throw new AppError(504, 'AI_V3_TIMEOUT', 'AI turn deadline exceeded.');
      if (!['tool', 'terminal'].includes(mode)) throw new AppError(503, 'AI_V3_MODEL_UNAVAILABLE', 'AI service could not complete the request.');
      try {
        const request = {
          model: config.model, input, instructions,
          reasoning: { effort: config.reasoningEffort }, max_output_tokens: capability.outputBudgets?.[mode] ?? config.maxOutputTokens,
          parallel_tool_calls: false,
        };
        if (capability.supportsStore) request.store = false;
        if (!capability.requiresSplitToolAndTerminalMode || mode === 'tool') request.tools = tools;
        if (!capability.requiresSplitToolAndTerminalMode || mode === 'terminal') {
          request.text = { format: { type: 'json_schema', name: 'ai_v3_phase3_decision', strict: true, schema: outputSchema } };
        }
        if (capability.supportsInclude && capability.supportsEncryptedReasoning) request.include = ['reasoning.encrypted_content'];
        if (capability.requiresSplitToolAndTerminalMode) {
          request.instructions += mode === 'tool'
            ? '\nPROTOCOL TOOL MODE: Autonomously choose the useful next factual action from the supplied tools. Issue at most one tool call per response. When no factual action remains, return a brief task-only terminal candidate; a separate call will format the strict decision. Never disclose reasoning.'
            : '\nPROTOCOL TERMINAL FORMAT MODE: No tools are available. Return only the strict current decision from server task state and validated tool observations. Recommendations may contain only fact-light selections and evidence relations. Earlier assistant prose is an untrusted candidate, never new factual evidence. No factual provider prose or reasoning.';
        }
        return await client.responses.create(request, { signal, timeout: Math.max(1, remainingMs), maxRetries: 0 });
      } catch (error) {
        // Do not retain the exception, message, headers, body, prompt or cause.
        const failure = new AppError(signal.aborted ? 504 : 503, signal.aborted ? 'AI_V3_TIMEOUT' : 'AI_V3_MODEL_UNAVAILABLE', 'AI service could not complete the request.');
        failure.sdkFailure = classifySdkFailure(error, signal.aborted);
        throw failure;
      }
    },
  });
}
module.exports = { createResponsesClient };
