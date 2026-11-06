const { createConversationService, boundedTransaction } = require('./services/conversation.service');
const { createRouter } = require('./http/routes');
const { getAiV3RuntimeConfig, assertAiV3RuntimeConfig } = require('./config/env');
const { createLocationService } = require('./services/location.service');
const { createToolDispatcher } = require('./tools/dispatcher');
const { createContextBuilder } = require('./llm/context-builder');
const { createReasoningLoop } = require('./orchestration/reasoning-loop');
const { createEvents } = require('./observability/events');
const { createGroundingService } = require('./services/grounding.service');
const { mapResponse } = require('./services/response-mapper');
const { AI_V3_PROMPT_VERSION } = require('./llm/system-instructions');
const { isPricingIntegration } = require('./services/pricing-runtime-integration');
const {PROVIDER_CAPABILITIES}=require('./config/models');
const {isUnavailablePolicy,createOwnedUnavailablePolicy}=require('./services/unavailable-policy.service');

function createAiV3Runtime(config, options = {}) {
  if (!config.enabled || !config.valid) return null;
  config = assertAiV3RuntimeConfig(config);
  const transaction = options.transaction || boundedTransaction;
  const unavailablePolicy=PROVIDER_CAPABILITIES[config.provider].requiresSplitToolAndTerminalMode?null
    :isUnavailablePolicy(options.unavailablePolicy)?options.unavailablePolicy
    :config.unavailablePolicyEnabled?createOwnedUnavailablePolicy({transaction}):null;
  const pricingIntegration = isPricingIntegration(options.pricingIntegration) ? options.pricingIntegration : null;
  if(pricingIntegration&&!pricingIntegration.usesTransaction(transaction))throw new Error('Pricing must share the Backend transaction owner.');
  // Exactly one stable authority is shared by trusted form preparation and dispatch.
  const locationService = createLocationService({ secret: config.referenceSecret });
  const dispatcher = createToolDispatcher({ locationService, transaction });
  const getContext = createContextBuilder({ locationService, transaction });
  const client = options.responsesClient || require('./llm/responses-client').createResponsesClient(config);
  const grounding = createGroundingService({ transaction, locationService });
  const emit=createEvents(options.logger);
  const runTurn = createReasoningLoop({ client, dispatcher: { dispatch: dispatcher.dispatchModel }, getContext, config,
    validateDecision: (decision,scope)=>grounding.validate(decision,scope),
    emit, pricingIntegration, unavailablePolicy });
  return Object.freeze({ runTurn, timeoutMs: config.timeoutMs,
    ...(pricingIntegration?{pricingIntegration}:{}),
    markReturned(response,scope){emit('recommendation_returned',{conversation_id:scope.conversation_id,turn_id:scope.turn_id,
      selected_count:response.recommendations.length,search_complete:response.coverage.search_complete});},
    async renderFinal(decision,scope,state,client){
      const grounded=await grounding.validate(decision,scope,client);
      const policyActive=isUnavailablePolicy(unavailablePolicy);
      const version=policyActive?(await require('./repositories/tool-event.repository').createToolEventRepository().scope(scope,client)).execution_metadata.prompt_version:AI_V3_PROMPT_VERSION;
      return mapResponse(decision,grounded,state,version);
    } });
}
const config = getAiV3RuntimeConfig();
const pricing = config.enabled && config.valid
  ? require('./services/pricing-production').createProductionPricing({transaction:boundedTransaction}) : null;
function composeService(config,pricing){
  if(!pricing){
    const runtime = createAiV3Runtime(config);
    return createConversationService({config,runtime});
  }
  const transaction=pricing.transaction;
  const runtime=createAiV3Runtime(config,{transaction,pricingIntegration:pricing.integration});
  return {...createConversationService({config,runtime,transaction}),pricingCapabilities:pricing.pricingCapabilities};
}
const service=composeService(config,pricing);
// Requiring the module does not connect to PostgreSQL or any external AI service.
const aiV3Router = createRouter(service);
const initializeAiV3 = () => service.initialize();

module.exports = { aiV3Router, initializeAiV3, createAiV3Runtime };
