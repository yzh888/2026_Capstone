const { z } = require('zod');
const { withTransaction } = require('../../config/database');
const { AppError } = require('../../utils/app-error');
const { getAiV3Config } = require('../config/env');
const { createConversationRepository } = require('../repositories/conversation.repository');
const { createMessageRepository } = require('../repositories/message.repository');
const { createToolEventRepository } = require('../repositories/tool-event.repository');
const { requireActiveCustomer, assertOwner } = require('../http/ownership');
const { initialTaskState, requestHash, executionMetadata, executionUpdateSchema } = require('../orchestration/conversation-state');
const { createTurnGuard } = require('../orchestration/turn-guard');
const { reconcileStructuredSchedule } = require('../orchestration/reconcile-structured-schedule');
const { taskStateSchema } = require('../schemas/task-state.schema');
const { publicTaskState } = require('../schemas/location-authority.schema');
const { prepareLocationAuthority } = require('./location-authority.service');
const { createCatalogRepository } = require('../repositories/catalog.repository');
const { publicResponseSchema } = require('../schemas/public-response.schema');
const { mapResponse } = require('./response-mapper');
const { validateObjectiveChange } = require('./objective-change.service');
const { isPricingIntegration } = require('./pricing-runtime-integration');
const { pricingDecisionSchema } = require('../schemas/pricing-decision.schema');
const { pricingPublicResponseSchema } = require('./pricing-response-mapper');
const { supportedPricingResponseSchema } = require('./pricing-product-response');
const {
  parseInput, createConversationSchema, submitMessageSchema, phase3ResponseSchema,
  conversationParamsSchema, conversationQuerySchema,
} = require('../schemas/api.schemas');

async function boundedTransaction(work) {
  return withTransaction(async (client) => {
    await client.query("SELECT set_config('statement_timeout','5000',true)");
    await client.query("SELECT set_config('lock_timeout','5000',true)");
    return work(client);
  });
}

function publicConversation(row) {
  return {
    id: row.id, state_revision: row.state_revision,
    task_state: publicTaskState(taskStateSchema.parse(row.task_state)),
    created_at: row.created_at, updated_at: row.updated_at,
  };
}
function publicAssistantResponse(value, pricingResponse = false) {
  // Older Phase 3 rows may contain model metadata. Strip it on read/replay,
  // without rewriting historical database content or the test-only foundation DTO.
  if (value?.metadata && typeof value.metadata === 'object' && !Array.isArray(value.metadata)) {
    const { model: _internalModel, ...metadata } = value.metadata;
    value = { ...value, metadata };
  }
  if(value?.status==='pricing_analysis'){
    if(!pricingResponse)throw new AppError(409,'PRICING_COMPATIBILITY_CONFLICT','Saved response requires its original supported contract.');
    return supportedPricingResponseSchema.parse(value);
  }
  if(['clarification','out_of_scope','unavailable','recommendations','no_match'].includes(value?.status))return publicResponseSchema.parse(value);
  if(process.env.NODE_ENV==='test'){
    const testResponse=z.object({type:z.literal('test_only'),text:z.string().max(500)}).strict().safeParse(value);
    if(testResponse.success)return testResponse.data;
  }
  throw new AppError(503,'AI_V3_UNAVAILABLE','Saved response is unavailable.');
}
function publicMessage(row, pricingResponse = false) {
  return {
    id: row.id, turn_id: row.role === 'user' ? row.id : row.turn_id,
    sequence_no: String(row.sequence_no), role: row.role, text: row.body || null,
    response: row.role === 'assistant' ? publicAssistantResponse(row.structured_content,pricingResponse) : null,
    ...(pricingResponse?{historical:true,authoritative:false}:{}),
    status: row.processing_status || null, error_code: row.error_code || null,
    created_at: row.created_at, finished_at: row.finished_at || null,
  };
}

function createConversationService(options = {}) {
  const config = options.config || getAiV3Config();
  const conversations = options.conversations || createConversationRepository();
  const messages = options.messages || createMessageRepository();
  const events = options.events || createToolEventRepository();
  const transaction = options.transaction || boundedTransaction;
  const pricing = isPricingIntegration(options.runtime?.pricingIntegration) ? options.runtime.pricingIntegration : null;
  if(pricing&&!pricing.usesTransaction(transaction))throw new Error('Pricing must share the conversation transaction owner.');
  const authorize = options.authorize || requireActiveCustomer;
  const guard = options.guard || createTurnGuard();
  const authorityCatalog = createCatalogRepository();
  let ready = false;
  let initialization;
  function available() {
    if (!config.valid) throw new AppError(503, 'AI_V3_UNAVAILABLE', 'AI conversations are unavailable.');
    if (!config.enabled) throw new AppError(503, 'AI_V3_DISABLED', 'AI V3 is disabled.');
    if (!ready) throw new AppError(503, 'AI_V3_UNAVAILABLE', 'AI conversations are unavailable.');
  }
  async function owned(id, userId, client, lock = false) {
    await authorize(userId, client);
    return assertOwner(await conversations.findOwned(id, userId, client, lock), userId);
  }
  async function replay(row, hash, client, pricingRequest = null) {
    if (row.request_hash !== hash) {
      throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Request ID was used for different input.');
    }
    const assistant = await messages.assistant(row.conversation_id, row.id, client);
    const pricingResponse=assistant?.structured_content?.status==='pricing_analysis';
    if(pricingResponse){
      if(!pricing)throw new AppError(409,'PRICING_COMPATIBILITY_CONFLICT','Saved response requires its original supported contract.');
      pricing.readSaved(assistant.structured_content,row,pricingRequest);
    }else if(row.execution_metadata?.pricing_contract||pricingRequest){
      if(!pricing)throw new AppError(409,'PRICING_COMPATIBILITY_CONFLICT','Request response contract changed.');
      pricing.compatible(row,pricingRequest);
    }
    return {
      conversation_id: row.conversation_id, turn_id: row.id,
      status: row.processing_status, error_code: row.error_code || null,
      response: assistant ? publicAssistantResponse(assistant.structured_content,pricingResponse) : null,
    };
  }
  async function executeTurn(userId, id, input, handler, { timeoutMs, production = false, finalizeResponse }) {
      const deadline = new Date(Date.now() + timeoutMs);
      available();
      parseInput(conversationParamsSchema, { id });
      const body = parseInput(submitMessageSchema, input);
      const pricingRequest=await transaction(async client=>{
        await owned(id,userId,client);
        return production&&pricing?pricing.admitRequest({user_id:userId,conversation_id:id},client,body):null;
      });
      if(body.pricing_selection&&!pricingRequest)throw new AppError(409,'PRICING_CAPABILITY_REQUIRED','Pricing is unavailable for this request.');
      const pricingContract=pricingRequest?pricing.contract(pricingRequest):null;
      const hash = pricingContract ? requestHash({request:body,response_contract:pricingContract}) : requestHash(body);
      const reservation = guard.reserve(id, body.client_request_id, hash);
      if (!reservation.acquired) {
        return { conversation_id: id, turn_id: reservation.turnId, status: 'processing', error_code: null, response: null };
      }
      let turn;
      let committedRevision;
      let timer;
      let latestMetadata;
      const abort = new AbortController();
      try {
        const admission = await transaction(async (client) => {
          const conversation = await owned(id, userId, client, true);
          const existing = await messages.findRequest(id, body.client_request_id, client);
          if (existing) {
            if(existing.execution_metadata?.pricing_contract||pricingRequest){
              if(!pricing)throw new AppError(409,'PRICING_COMPATIBILITY_CONFLICT','Request response contract changed.');
              pricing.compatible(existing,pricingRequest);
              if(existing.request_hash!==hash)throw new AppError(409,'IDEMPOTENCY_CONFLICT','Request ID was used for different input.');
            }
            if (existing.processing_status === 'processing') {
              await events.interruptProcessing(client, id);
              await messages.interruptProcessing(client, id);
              existing.processing_status = 'interrupted';
              existing.error_code = 'AI_V3_INTERRUPTED';
            }
            return { replay: await replay(existing, hash, client,pricingRequest) };
          }
          if (conversation.state_revision !== body.expected_revision) {
            throw new AppError(409, 'STATE_CONFLICT', 'Conversation revision has changed.');
          }
          validateObjectiveChange(body.context?.objective_change, conversation.task_state, body.text);
          // No local handler owns these durable rows: recover once, without replay.
          await events.interruptProcessing(client, id);
          await messages.interruptProcessing(client, id);
          if (await messages.userTurnCount(id, client) >= 100) {
            throw new AppError(429, 'AI_RATE_LIMITED', 'Start a new conversation after 100 turns.');
          }
          const metadata=executionMetadata(deadline);
          if(pricingContract)metadata.pricing_contract=pricingContract;
          const row = await messages.insertTurn(id, body, hash, taskStateSchema.parse(conversation.task_state), metadata, client);
          const authority = await prepareLocationAuthority(conversation.task_state, row,
            { catalog: authorityCatalog, client, conversationId: id });
          let baseRevision = conversation.state_revision;
          if (authority.revoke) {
            authority.state.metadata.revision = row.input_revision + 1;
            if (!await events.saveWorking({ conversation_id: id, turn_id: row.id, task_revision: row.input_revision }, authority.state, client)
              || !await conversations.commitState(id, userId, row.input_revision, authority.state, client, row.id)) {
              throw new AppError(409, 'STATE_CONFLICT', 'Conversation revision has changed.');
            }
            baseRevision = authority.state.metadata.revision;
          } else if (authority.changed) {
            // First authorization stages proof only. It neither grants authority
            // nor creates a separate committed task revision before the model.
            const staged = await client.query("UPDATE ai_messages SET task_snapshot=$4 WHERE conversation_id=$1 AND id=$2 AND role='user' AND processing_status='processing' AND (task_snapshot->'metadata'->>'revision')::integer=$3 AND (execution_metadata->>'deadline_at')::timestamptz>clock_timestamp() RETURNING id",
              [id, row.id, row.input_revision, authority.state]);
            if (staged.rowCount !== 1) throw new AppError(504, 'AI_V3_TIMEOUT', 'AI turn deadline exceeded.');
          }
          row.task_snapshot = authority.state;
          const reconciled = reconcileStructuredSchedule(authority.state, row);
          if (reconciled.changed) {
            const saved = await events.saveWorking({ conversation_id: id, turn_id: row.id,
              task_revision: authority.state.metadata.revision }, reconciled.state, client);
            if (!saved) throw new AppError(504, 'AI_V3_TIMEOUT', 'AI turn deadline exceeded.');
            row.task_snapshot = reconciled.state;
          }
          return { turn: row, committedRevision: baseRevision };
        });
        if (admission.replay) return admission.replay;
        turn = admission.turn;
        committedRevision = admission.committedRevision;
        reservation.setTurnId(turn.id);
        // Handler receives detached state; failed mutations cannot change committed state.
        const output = await Promise.race([
          Promise.resolve().then(() => handler({
            turn_id: turn.id, state: structuredClone(turn.task_snapshot), signal: abort.signal,
            scope: { user_id: userId, conversation_id: id, turn_id: turn.id, task_revision: turn.input_revision }, deadline,
            ...(pricingRequest?{pricingRequest}:{}),
            async onMetadata(value) {
              latestMetadata = executionUpdateSchema.parse(value);
              await transaction(client => client.query("UPDATE ai_messages SET execution_metadata=execution_metadata || $3::jsonb WHERE conversation_id=$1 AND id=$2 AND role='user' AND processing_status='processing'", [id,turn.id,latestMetadata]));
            },
          })),
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              abort.abort();
              reject(new AppError(504, 'AI_V3_TIMEOUT', 'AI turn deadline exceeded.'));
            }, Math.max(1, deadline.getTime() - Date.now()));
          }),
        ]);
        const result = z.object({
          response: production ? pricingRequest ? z.union([publicResponseSchema,pricingDecisionSchema]) : publicResponseSchema
            : z.object({ type: z.literal('test_only'), text: z.string().max(500) }).strict(),
          state: taskStateSchema,
        }).strict().parse(output);
        const persisted = await transaction(async (client) => {
          const conversation = await owned(id, userId, client, true);
          const liveTurn = await messages.findTurn(id, turn.id, client, true);
          if (!liveTurn || liveTurn.processing_status !== 'processing' || Date.now() >= deadline.getTime()) {
            throw new AppError(504, 'AI_V3_TIMEOUT', 'AI turn deadline exceeded.');
          }
          if (conversation.state_revision !== committedRevision) {
            throw new AppError(409, 'STATE_CONFLICT', 'Conversation revision has changed.');
          }
          if (result.state.metadata.revision < turn.input_revision) throw new Error('Invalid working revision.');
          if (production && requestHash(result.state) !== requestHash(liveTurn.task_snapshot)) throw new Error('Runtime state is not the server working snapshot.');
          let pricingScope,pricingRuntime;
          if(production&&result.response.status==='pricing_analysis'){
            if(!pricingRequest||!pricing)throw new Error('Authorized Pricing finalization required.');
            pricingScope={user_id:userId,conversation_id:id,turn_id:turn.id,task_revision:result.state.metadata.revision};
            pricingRuntime={deadline_at:deadline.toISOString(),signal:abort.signal};
            result.response=await pricing.prepare(result.response,pricingRequest,pricingScope,client,pricingRuntime);
          }else if(production&&['recommendations','no_match'].includes(result.response.status)){
            if(typeof finalizeResponse!=='function')throw new Error('Grounded finalization required.');
            result.response=publicResponseSchema.parse(await finalizeResponse(result.state,client,turn));
          }
          if(pricingScope){
            await pricing.beforeSave(result.response,pricingRequest,pricingScope,client,pricingRuntime);
            if(abort.signal.aborted||Date.now()>=deadline.getTime())throw new AppError(504,'AI_V3_TIMEOUT','AI turn deadline exceeded.');
          }
          const assistant = await messages.insertAssistant(id, turn.id, result.response, client);
          if (!assistant) throw new AppError(504, 'AI_V3_TIMEOUT', 'Turn is no longer writable.');
          const finalState = structuredClone(result.state);
          if (production) finalState.metadata.pending_clarification = result.response.status === 'clarification'
            ? { assistant_message_id: assistant.id, missing_fields: result.response.clarification.missing_fields, question: result.response.clarification.question } : null;
          const committed = await conversations.commitState(id, userId, committedRevision, finalState, client, turn.id);
          if (!committed) throw new AppError(504, 'AI_V3_TIMEOUT', 'Turn is no longer writable.');
          const finished = await messages.finish(id, turn.id, 'completed', null, client);
          if (!finished) throw new AppError(504, 'AI_V3_TIMEOUT', 'Turn is no longer writable.');
          return replay(finished, hash, client,pricingRequest);
        });
        if(production&&persisted.response?.status==='recommendations')options.runtime.markReturned?.(persisted.response,
          {conversation_id:id,turn_id:turn.id});
        return persisted;
      } catch (error) {
        if (!turn) throw error;
        const code = error instanceof AppError && ['AI_V3_TIMEOUT', 'STATE_CONFLICT'].includes(error.code)
          ? error.code : 'AI_V3_UNAVAILABLE';
        await transaction(async (client) => {
          await events.interruptProcessing(client, id);
          if (production && latestMetadata) await client.query("UPDATE ai_messages SET execution_metadata=execution_metadata || $3::jsonb WHERE conversation_id=$1 AND id=$2 AND processing_status='processing'", [id,turn.id,latestMetadata]);
          await messages.finish(id, turn.id, 'failed', code, client);
        }).catch(() => {}); // Durable processing marker remains for next startup/request.
        throw new AppError(code === 'AI_V3_TIMEOUT' ? 504 : 503, code, 'AI turn did not complete.',
          { conversation_id: id, turn_id: turn.id });
      } finally {
        clearTimeout(timer);
        abort.abort();
        reservation.release();
      }
  }
  return {
    async initialize() {
      if (!config.valid) return { ready: false, error_code: 'AI_V3_UNAVAILABLE' };
      if (!config.enabled) return { ready: false, interruptedTurns: 0, interruptedEvents: 0 };
      if (!initialization) {
        initialization = (async () => {
          try {
            const counts = await transaction(async (client) => ({
              interruptedEvents: await events.interruptProcessing(client),
              interruptedTurns: await messages.interruptProcessing(client),
            }));
            ready = true;
            return { ready, ...counts };
          } catch {
            ready = false;
            return { ready: false, error_code: 'AI_V3_UNAVAILABLE' };
          }
        })();
      }
      return initialization;
    },
    isReady: () => ready,
    async create(userId, input) {
      available();
      const body = parseInput(createConversationSchema, input);
      const hash = requestHash(body);
      return transaction(async (client) => {
        await authorize(userId, client);
        const row = await conversations.create(userId, body.client_request_id, hash, initialTaskState(body), client);
        if (row.creation_request_hash !== hash) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Request ID was used for different input.');
        }
        return publicConversation(row);
      });
    },
    async get(userId, id, input = {}) {
      available();
      parseInput(conversationParamsSchema, { id });
      const query = parseInput(conversationQuerySchema, input);
      return transaction(async (client) => {
        const row = await owned(id, userId, client, true);
        const page = await messages.list(id, query, client);
        let historyTicket;
        const projected=[];
        for(const message of page.rows){
          const pricingResponse=message.role==='assistant'&&message.structured_content?.status==='pricing_analysis';
          if(pricingResponse){
            if(!pricing)throw new AppError(409,'PRICING_COMPATIBILITY_CONFLICT','Saved response requires its original supported contract.');
            historyTicket??=await pricing.admitRequest({user_id:userId,conversation_id:id},client,
              message.structured_content.product_version?{pricing_response_version:message.structured_content.product_version}:undefined);
            const origin=await messages.findTurn(id,message.turn_id,client);
            pricing.readSaved(message.structured_content,origin,historyTicket);
          }
          projected.push(publicMessage(message,pricingResponse));
        }
        return { ...publicConversation(row), messages: projected, next_cursor: page.nextCursor };
      });
    },
    async remove(userId, id) {
      available();
      parseInput(conversationParamsSchema, { id });
      // Check ownership before even revealing whether this conversation is busy.
      await transaction((client) => owned(id, userId, client));
      const reservation = guard.reserve(id, 'delete', 'delete');
      try {
        await transaction(async (client) => {
          await owned(id, userId, client, true);
          if (await messages.hasProcessing(id, client)) {
            throw new AppError(409, 'TURN_IN_PROGRESS', 'A turn is still processing.');
          }
          await conversations.deleteOwned(id, userId, client);
        });
      } finally { reservation.release(); }
    },
    async submit(userId, id, input) {
      available();
      parseInput(conversationParamsSchema, { id });
      parseInput(submitMessageSchema, input);
      if (!options.runtime) {
        await transaction((client) => owned(id, userId, client));
        throw new AppError(503, 'AI_V3_NOT_READY', 'AI reasoning runtime is not configured.');
      }
      let finalDecision;
      return executeTurn(userId,id,input,async context => {
        const output = await options.runtime.runTurn(context);
        finalDecision=output.decision;
        const response=output.decision.status==='pricing_analysis'
          ? pricingDecisionSchema.parse(output.decision)
          : mapResponse(output.decision,output.grounded,output.state,output.metadata.prompt_version);
        return { response, state:output.state };
      },{timeoutMs:options.runtime.timeoutMs,production:true,async finalizeResponse(state,client,turn){
        if(typeof options.runtime.renderFinal!=='function')throw new Error('Grounded runtime required.');
        return options.runtime.renderFinal(finalDecision,{user_id:userId,conversation_id:id,turn_id:turn.id,task_revision:state.metadata.revision},state,client);
      }});
    },
    // Isolated foundation test harness delegates to shared admission/finalization only.
    async admitTestTurn(userId, id, input, handler, { timeoutMs = 1000 } = {}) {
      if (process.env.NODE_ENV !== 'test') throw new AppError(503, 'AI_V3_NOT_READY', 'Test handlers are unavailable.');
      if (typeof handler !== 'function' || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 45000) throw new Error('Invalid test harness options.');
      return executeTurn(userId,id,input,handler,{timeoutMs});
    },
  };
}

module.exports = { createConversationService, boundedTransaction };
