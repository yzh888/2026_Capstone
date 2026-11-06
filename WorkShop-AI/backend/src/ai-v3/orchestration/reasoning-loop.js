const { AppError } = require('../../utils/app-error');
const { registry } = require('../tools/registry');
const { validateToolResult } = require('../schemas/tool-results.schemas');
const { projectModelObservation } = require('../llm/model-observation');
const { decisionSchema, responsesSchema, AI_V3_DECISION_SCHEMA_VERSION } = require('../schemas/decision.schema');
const { nativeTools } = require('../llm/context-builder');
const { systemInstructions, AI_V3_PROMPT_VERSION } = require('../llm/system-instructions');
const { requestHash } = require('./conversation-state');
const { assertAiV3RuntimeConfig } = require('../config/env');
const { PROVIDER_CAPABILITIES } = require('../config/models');
const { recommendationDecisionSchema, PHASE4_DECISION_VERSION } = require('../schemas/recommendation-decision.schema');
const { isPricingIntegration } = require('../services/pricing-runtime-integration');
const { pricingDecisionSchema } = require('../schemas/pricing-decision.schema');
const { taskFields } = require('../schemas/task-state.schema');
const { isUnavailablePolicy } = require('../services/unavailable-policy.service');

const FORM_LOCATION_CALL_ID = 'server_form_location';
// The server rules staged this turn's form location as not conflicting with the text.
function stagedFormLocation({ state, turn }, scope) {
  const staged = state.metadata.location_authority;
  return staged?.status === 'pending' && staged.kind === 'structured' && staged.source_message_id === scope.turn_id
    && Boolean(turn?.structured_content?.context?.location);
}
function formLocationConfirmed({ state }, scope) {
  const authority = state.metadata.location_authority;
  return authority?.status === 'active' && authority.kind === 'structured' && authority.source_message_id === scope.turn_id;
}
// The location selection plus, when this turn carries the user's confirmed
// objective_change, that same replacement (the trusted updater requires both in
// one atomic update). Null/empty preserves every other known field.
function formLocationProposal(state, turn) {
  const task = Object.fromEntries(taskFields.filter(field => field !== 'location_ref')
    .map(field => [field, typeof state[field] === 'boolean' ? state[field] : Array.isArray(state[field]) ? [] : null]));
  const change = turn?.structured_content?.context?.objective_change;
  const needs = change ? state.needs.map(need => need.id === change.need_id ? { ...need, description: change.description } : need) : [];
  return { task: { ...task, needs, location_selection: 'current_form' } };
}

function suppliedPreferenceDetails(task,state,text){
  if(!Array.isArray(task?.needs)||typeof text!=='string'||/^yes[.!]?$/i.test(text.trim()))return false;
  // This only prevents a redundant generic question. It never authorizes an
  // edit: the binder, trusted validator and normal atomic persistence still do.
  if(state.needs.some(old=>!task.needs.some(n=>n.id===old.id)))return false;
  const changed=task.needs.filter(n=>!state.needs.some(old=>old.id===n.id&&old.description===n.description&&old.importance===n.importance));
  return changed.length>0&&changed.every(n=>n.importance==='preference'&&typeof n.description==='string'&&n.description.trim().length>0&&text.includes(n.description));
}

function createReasoningLoop({ client, dispatcher, getContext, validateDecision, config, emit = () => {}, pricingIntegration, unavailablePolicy }) {
  config = assertAiV3RuntimeConfig(config);
  const capability = PROVIDER_CAPABILITIES[config.provider];
  const legacyTools = nativeTools(), legacyOutputSchema = responsesSchema(recommendationDecisionSchema);
  const pricing = isPricingIntegration(pricingIntegration) ? pricingIntegration : null;
  const policy = !capability.requiresSplitToolAndTerminalMode&&isUnavailablePolicy(unavailablePolicy) ? unavailablePolicy : null;
  return async function runTurn({ scope, deadline, signal, onMetadata = async () => {}, pricingRequest = null }) {
    const pricingEnabled = Boolean(pricing && pricingRequest);
    const pricingRuntime = {deadline_at:deadline.toISOString(),signal};
    const tools = pricingEnabled ? [...legacyTools,pricing.nativeTool()] : legacyTools;
    const baseSchema = pricingEnabled ? pricing.outputSchema() : legacyOutputSchema;
    const baseInstructions = pricingEnabled ? pricing.instructionsFor(systemInstructions) : systemInstructions;
    const outputSchema = policy ? policy.outputSchema(baseSchema,pricingEnabled) : baseSchema;
    const instructions = policy ? policy.instructionsFor(baseInstructions) : baseInstructions;
    const promptVersion = (pricingEnabled ? 'ai-v3-pricing-prompt-v1a' : AI_V3_PROMPT_VERSION)+(policy?'-'+policy.version:'');
    const decisionVersion = (pricingEnabled ? 'ai-v3-pricing-decision-v1a' : PHASE4_DECISION_VERSION)+(policy?'-'+policy.version:'');
    const started = Date.now(), input = [], seenIds = new Set(), repeated = new Map();
    let rounds = 0, calls = 0, repairs = 0, factualReplans = 0, unchangedUpdates = 0, multiCallCorrections = 0;
    let structureFailures = 0;const groundingIssues = [];
    let groundingRevision = null, unavailableRepairUsed = false;
    let mode = 'tool';
    let semanticRepairPending = false, semanticRepairUsed = false, clarificationRepairUsed = false;
    let suppliedNeedsRejected = false;
    const resolvedLocationIds = new Set();
    let repairableLocation = false, formLocationRepairUsed = false;
    const metadata = { model: null, prompt_version: null, decision_schema_version: null,
      input_tokens: null, output_tokens: null, tool_rounds: 0, attempted_tool_calls: 0 };
    const trace = { conversation_id: scope.conversation_id, turn_id: scope.turn_id };
    const stop = code => { throw new AppError(code === 'AI_V3_TIMEOUT' ? 504 : 503, code, 'AI turn could not complete safely.'); };
    const check = () => { if (signal.aborted || Date.now() >= deadline.getTime()) stop('AI_V3_TIMEOUT'); };
    const context = async () => {
      check();const value = await getContext(scope);
      if (groundingRevision !== value.state.metadata.revision) {
        groundingIssues.length = 0;
        groundingRevision = value.state.metadata.revision;
      }
      if(pricingEnabled)value.modelContext={...value.modelContext,pricing:await pricing.context(pricingRequest,
        {...scope,task_revision:value.state.metadata.revision},pricingRuntime)};
      check();return value;
    };
    let current;
    emit('turn_started', trace);
    try {
      current = await context();
      if (typeof current.turn?.client_request_id === 'string'
        && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(current.turn.client_request_id)) {
        trace.client_request_id = current.turn.client_request_id;
      }
      // Confirm a staged form location through the normal binder and trusted
      // validator, instead of waiting for the model to choose current_form.
      // If validation rejects it, nothing is written, the location stays pending,
      // and the rejection is reported (the tool event also keeps the result).
      if (stagedFormLocation(current, scope)) {
        seenIds.add(FORM_LOCATION_CALL_ID); calls++;
        try {
          const result = validateToolResult(await dispatcher.dispatch('update_task_state', formLocationProposal(current.state, current.turn),
            { ...scope, task_revision: current.state.metadata.revision, call_id: FORM_LOCATION_CALL_ID }));
          emit(result.status === 'error' ? 'tool_failed' : 'tool_completed', { ...trace, tool_name: 'update_task_state', round: 0, call: calls,
            evidence_count: result.evidence.length, ...(result.error ? { code: result.error.code } : {}) });
          if (result.status !== 'error' && result.data?.accepted === false) emit('semantic_proposal_failed', { ...trace, tool_name: 'update_task_state',
            code: 'SEMANTIC_PROPOSAL_REJECTED', stage: 'after_dispatch', invalid_fields: result.data.invalid_fields, semantic_repair_attempt: 0 });
        } catch (error) {
          check();
          emit('tool_failed', { ...trace, tool_name: 'update_task_state', round: 0, call: calls, code: error instanceof AppError ? error.code : 'TOOL_EXECUTION_FAILED' });
        }
        current = await context();
      }
      input.push({ role: 'user', content: JSON.stringify({ server_context: current.modelContext }) });
      while (true) {
        check();
        if (Buffer.byteLength(JSON.stringify(input)) > 786432) stop('CONTEXT_LIMIT');
        Object.assign(metadata, { model: config.model, prompt_version: promptVersion,
          decision_schema_version: decisionVersion, tool_rounds: rounds, attempted_tool_calls: calls });
        const abort = new AbortController();
        const stopRequest = () => abort.abort();
        signal.addEventListener('abort', stopRequest, { once: true });
        const remainingMs = deadline.getTime() - Date.now();
        let timer;
        const response = await Promise.race([
          Promise.resolve().then(() => {
            check();
            const request = client.createResponse({ input: structuredClone(input), ...(mode === 'tool' ? { tools } : {}), outputSchema,
              instructions, signal: abort.signal, remainingMs, mode });
            // Record versions only after a model invocation was actually attempted.
            return Promise.all([request, onMetadata(metadata)]).then(([value]) => value);
          }),
          new Promise((_, reject) => { timer = setTimeout(() => {
            abort.abort(); reject(new AppError(504,'AI_V3_TIMEOUT','AI turn deadline exceeded.'));
          }, Math.max(1,remainingMs)); }),
        ]).finally(() => { clearTimeout(timer); signal.removeEventListener('abort',stopRequest); });
        check();
        if (response?.status !== 'completed' || response.error) stop(response?.status === 'incomplete' ? 'MODEL_INCOMPLETE' : 'MODEL_RESPONSE_FAILED');
        if (!Array.isArray(response.output) || !response.output.length || Buffer.byteLength(JSON.stringify(response.output)) > 262144) stop('MODEL_OUTPUT_INVALID');
        const executable = [], texts = [];
        for (const item of response.output) {
          if (!item || typeof item !== 'object') stop('MODEL_OUTPUT_INVALID');
          if (item.type === 'reasoning') continue; // Opaque continuation only; never interpret/log/persist.
          if (item.type === 'function_call') {
            if (item.status && item.status !== 'completed') stop('MODEL_INCOMPLETE');
            if (!/^[a-zA-Z0-9_-]{1,140}$/.test(item.call_id || '') || typeof item.name !== 'string') stop('MODEL_OUTPUT_INVALID');
            executable.push(item); continue;
          }
          if (item.type !== 'message' || item.role !== 'assistant' || item.status !== 'completed' || !Array.isArray(item.content)) stop('UNSUPPORTED_MODEL_ITEM');
          for (const content of item.content) {
            if (content.type === 'refusal') stop('MODEL_REFUSAL');
            if (content.type !== 'output_text' || typeof content.text !== 'string') stop('UNSUPPORTED_MODEL_ITEM');
            texts.push(content.text);
          }
        }
        for (const field of ['input_tokens','output_tokens']) {
          const count = response.usage?.[field];
          if (Number.isSafeInteger(count) && count >= 0) metadata[field] = (metadata[field] || 0) + count;
        }
        emit('response_completed', { ...trace, model: config.model, prompt_version: promptVersion,
          decision_schema_version: decisionVersion, round: rounds,
          ...(metadata.input_tokens !== null ? { input_tokens: metadata.input_tokens, output_tokens: metadata.output_tokens || 0 } : {}) });
        if (mode === 'terminal' && executable.length) stop(repairs ? 'INVALID_MODEL_DECISION' : 'UNSUPPORTED_MODEL_ITEM');
        if (executable.length > 1) {
          // Rejected calls are never dispatched or replayed as unanswered calls.
          // The single per-turn correction constrains count, not tool selection.
          if (capability.trustsParallelToolCalls || multiCallCorrections++) stop('PARALLEL_TOOL_CALLS_REJECTED');
          input.push({ role: 'user', content: 'Only one tool call may be issued in this response. Choose the single most appropriate next factual action.' });
          continue;
        }
        // Replay every accepted relevant item unchanged, including opaque reasoning.
        input.push(...response.output);
        if (executable.length) {
          if (rounds >= config.maxToolRounds) stop('TOOL_ROUND_LIMIT');
          if (calls >= Math.min(20,config.maxToolCalls)) stop('TOOL_CALL_LIMIT');
          const item = executable[0];
          if (seenIds.has(item.call_id)) stop('REUSED_TOOL_CALL_ID');
          seenIds.add(item.call_id); calls++; rounds++;
          Object.assign(metadata, { tool_rounds: rounds, attempted_tool_calls: calls });
          let args, observation, result, preBindingRecovery = false;
          const pricingCall = pricingEnabled && item.name === 'get_market_price_insights';
          const known = Object.hasOwn(registry,item.name) || pricingCall;
          if (known) emit('tool_started', { ...trace, tool_name: item.name, round: rounds, call: calls });
          const revisionBefore = current.state.metadata.revision;
          const stateBefore = current.state;
          const semanticRepairAttempt = item.name === 'update_task_state' && semanticRepairPending;
          if (semanticRepairAttempt) { semanticRepairPending = false; semanticRepairUsed = true; }
          try {
            if (!known) throw new AppError(409,'UNKNOWN_TOOL','Unknown native tool.');
            if (typeof item.arguments !== 'string' || Buffer.byteLength(item.arguments) > 65536) throw new AppError(400,'INVALID_TOOL_ARGUMENTS','Invalid tool arguments.');
            try { args = JSON.parse(item.arguments); } catch { throw new AppError(400,'INVALID_TOOL_ARGUMENTS','Invalid tool arguments.'); }
            // Arguments stay unchanged. Server scope always uses the real current revision.
            if(pricingCall){
              observation=await pricing.dispatch(args,{...scope,task_revision:revisionBefore,call_id:item.call_id},
                pricingRequest,pricingRuntime);
              check();
            }else{
              result = validateToolResult(await dispatcher.dispatch(item.name,args,
                { ...scope, task_revision: revisionBefore, call_id: item.call_id }));
              check();
              observation = projectModelObservation(result,args);
            }
            if (known && !pricingCall) emit(result.status === 'error' ? 'tool_failed' : 'tool_completed',
              { ...trace,tool_name:item.name,round:rounds,call:calls,evidence_count:result.evidence.length,
                ...(result.error ? {code:result.error.code} : {}) });
          } catch (error) {
            check();
            const code = error instanceof AppError && ['UNKNOWN_TOOL','STALE_TASK_REVISION','TOOL_CALL_CONFLICT','TOOL_CALL_LIMIT',
              'TURN_NOT_ACTIVE','INVALID_TOOL_ARGUMENTS','CANDIDATE_REQUIRED','INVALID_REFERENCE'].includes(error.code) ? error.code : 'INVALID_TOOL_ARGUMENTS';
            observation = { type:'tool_request_rejected',status:'error',error_code:code,current_task_revision:revisionBefore };
            if (known) emit('tool_failed',{...trace,tool_name:item.name,round:rounds,call:calls,code});
            if (item.name === 'update_task_state' && error instanceof AppError
              && code === 'CANDIDATE_REQUIRED' && error.semanticDiagnostic?.stage === 'before_dispatch') {
              preBindingRecovery = error.semanticDiagnostic.preserveLocation === true;
              emit('semantic_proposal_failed', { ...trace, tool_name: item.name, code, stage: 'before_dispatch',
                invalid_fields: ['location_selection'], semantic_repair_attempt: semanticRepairAttempt ? 1 : 0 });
            }
          }
          check();
          current = await context();
          input.push({ type:'function_call_output',call_id:item.call_id,output:JSON.stringify(observation) });
          input.push({ role:'user',content:JSON.stringify({ server_context:current.modelContext }) });
          if (item.name === 'resolve_location' && result?.status === 'ok' && !result.data.ambiguous && result.data.matches.length === 1) {
            resolvedLocationIds.add(result.data.matches[0].location_id);
          }
          if (item.name === 'update_task_state') {
            const rejected = result?.status !== 'error' && result?.data?.accepted === false;
            if(rejected&&result.data.invalid_fields.includes('needs')&&suppliedPreferenceDetails(args?.task,stateBefore,current.turn?.body))suppliedNeedsRejected=true;
            if (result?.status === 'error') emit('semantic_proposal_failed', { ...trace, tool_name: item.name, code: result.error.code,
              stage: 'after_dispatch', invalid_fields: [], semantic_repair_attempt: semanticRepairAttempt ? 1 : 0 });
            if (rejected) emit('semantic_proposal_failed', { ...trace, tool_name: item.name, code: 'SEMANTIC_PROPOSAL_REJECTED',
              stage: 'after_dispatch', invalid_fields: result.data.invalid_fields, semantic_repair_attempt: semanticRepairAttempt ? 1 : 0 });
            if ((rejected || preBindingRecovery) && !semanticRepairUsed) {
              semanticRepairPending = true;
              repairableLocation = preBindingRecovery || (resolvedLocationIds.has(args?.task?.location_selection)
                && !result.data.invalid_fields.includes('location_ref'));
              // A bounded correction instruction, never a server-authored proposal,
              // forced tool choice, state write or relaxation of binder authority.
              input.push({ role: 'user', content: JSON.stringify({ type: 'semantic_task_repair',
                attempts_remaining: 1, current_task_revision: current.state.metadata.revision,
                invalid_fields: preBindingRecovery ? ['location_selection'] : observation.data.invalid_fields,
                missing_fields: preBindingRecovery ? current.modelContext.missing_fields || [] : observation.data.missing_fields,
                instruction: preBindingRecovery
                  ? 'The selector failed before dispatch. Preserve the already-authoritative confirmed location with location_selection=null; do not re-select it or invent a candidate/reference. Correct other fields only from eligible sources. One total semantic correction is allowed; binder validation is unchanged.'
                  : 'The atomic proposal was rejected. If correction is possible, correct only unsupported proposals using existing eligible sources; null/empty preserves known values. Retain valid selections already observed in this turn. Do not invent facts or repeat an already-answerable clarification. You may instead clarify genuinely unresolved information.'
                    +(result.data.invalid_fields.includes('needs')?' An established basic_service objective may change only to the exact replacement in a matching current user-owned objective_change confirmation. Otherwise preserve that objective, its ID and owned source; do not overwrite it directly or through problem_description. Add a new supported observation as a separate need with its own exact current-turn wording. A needs provenance rejection is not a missing customer requirement. Preserve other unchanged needs and IDs; each changed preference must retain eligible provenance. Do not paraphrase, drop custom needs, promote hard authority, or ask generically for details already supplied.':'') }) });
            } else if (rejected || preBindingRecovery || (semanticRepairAttempt && result?.data?.accepted !== true)) {
              // The single correction was consumed, including an invalid tool request.
              // Terminal mode removes all tools and rejects any further function call.
              mode = 'terminal';
              input.push({ role: 'user', content: JSON.stringify({ type: 'semantic_task_repair_exhausted',
                attempts_remaining: 0, current_task_revision: current.state.metadata.revision,
                instruction: 'No further tool attempts are allowed. Return a truthful clarification for unresolved information or unavailable; no rejected facts were committed.' }) });
            }
            unchangedUpdates = current.state.metadata.revision === revisionBefore ? unchangedUpdates + 1 : 0;
            if (!unchangedUpdates) repeated.clear();
            if (unchangedUpdates >= 3) stop('NO_PROGRESS');
          } else {
            const key = requestHash({name:item.name,args:args || item.arguments,revision:revisionBefore});
            repeated.set(key,(repeated.get(key)||0)+1);
            if (repeated.get(key)>=3) stop('NO_PROGRESS');
          }
          continue;
        }
        if (capability.requiresSplitToolAndTerminalMode && mode === 'tool') {
          // No Tool Mode prose becomes a public decision or a persisted message.
          current = await context();
          input.push({ role: 'user', content: JSON.stringify({ server_context: current.modelContext }) });
          mode = 'terminal';
          continue;
        }
        let decision, grounded, rawDecision, unavailableReason = null;
        try {
          const parsed=JSON.parse(texts.join(''));
          const projected=policy?policy.extract(parsed,pricingEnabled):{terminal:parsed,reason:null};unavailableReason=projected.reason;
          const raw=rawDecision=pricingEnabled ? pricing.parseTerminal(projected.terminal) : projected.terminal;
          // Historical Phase 3 mocked/recorded decisions remain accepted only for
          // their original statuses, with no new selection/citation authority.
          if(pricingEnabled&&raw.status==='pricing_analysis')decision=pricingDecisionSchema.parse(raw);
          else{
            decision=raw.recommendations===undefined?decisionSchema.parse(raw):recommendationDecisionSchema.parse(raw);
            if(!['recommendations','no_match'].includes(decision.status))decision=decisionSchema.parse({status:decision.status,clarification:decision.clarification});
          }
          if(policy&&decision.status!=='unavailable'&&unavailableReason!==null)throw new Error('Unexpected unavailable reason.');
        } catch {
          structureFailures++;
          emit('terminal_decision_rejected',{...trace,decision_branch:pricingEnabled?'pricing_enhanced':'native',code:'DECISION_STRUCTURE_INVALID'});
          if (capability.requiresSplitToolAndTerminalMode) stop('INVALID_MODEL_DECISION');
          if (repairs++ >= 1) stop('INVALID_MODEL_DECISION');
          input.push({role:'user',content:JSON.stringify({type:'decision_repair',issues:[{code:'DECISION_STRUCTURE_INVALID',path:[]}]})});
          if(['recommendations','no_match'].includes(rawDecision?.status))emit('recommendation_repair_requested',trace);
          mode='terminal';
          continue;
        }
        // Only validated selectors/caveats, never hidden reasoning or a guessed
        // refusal reason. The unavailable branch has no reason field today.
        emit('terminal_decision_received',{...trace,decision_branch:pricingEnabled?'pricing_enhanced':'native',
          decision_source:'model_terminal',terminal_status:decision.status,
          clarification_missing_fields:decision.clarification?.missing_fields??[],
          selected_service_ids:decision.recommendations?.map(selection=>selection.service_id)??[],
          public_reason_codes:[...new Set(decision.recommendations?.flatMap(selection=>selection.caveat_codes)??[])],
          ...(unavailableReason?{unavailable_reason_code:unavailableReason}:{})});
        if(policy&&decision.status==='unavailable'){
          const assessment=await policy.assess(unavailableReason,{scope:{...scope,task_revision:current.state.metadata.revision},structureFailures,
            groundingIssues,repairsUsed:repairs,toolBudgetExhausted:rounds>=config.maxToolRounds||calls>=Math.min(20,config.maxToolCalls)});check();
          if(!assessment.supported){
            emit('unavailable_policy_rejected',{...trace,code:assessment.code,...(unavailableReason?{unavailable_reason_code:unavailableReason}:{})});
            if(repairs++>=1)stop('UNAVAILABLE_REASON_NOT_VERIFIED');
            unavailableRepairUsed = true;
            input.push({role:'user',content:JSON.stringify({type:'decision_repair',issues:[{code:assessment.code,path:['unavailable_reason']}],
              instruction:'The claimed unavailable reason is not supported by current server evidence. Use the same strict terminal schema and current observations to reconsider any truthful allowed terminal. No additional tools or guaranteed recommendation; do not invent failure evidence.'})});
            emit('unavailable_policy_repair_requested',trace);mode='terminal';continue;
          }
          emit('unavailable_policy_accepted',{...trace,unavailable_reason_code:assessment.reason,unavailable_reason_verified:true});
        }
        // Do not publish the already-answerable location question in place of the
        // offered correction. The model still chooses its proposal/tools; declining
        // that correction fails safely rather than claiming the location is missing.
        if (semanticRepairPending && repairableLocation && decision.status === 'clarification'
          && decision.clarification.missing_fields.includes('location_ref')) stop('SEMANTIC_TASK_REPAIR_REQUIRED');
        // The form location is already saved in this turn. Remind the model once not
        // to ask for it again; even if it does, the saved location is kept.
        if (decision.status === 'clarification' && decision.clarification.missing_fields.includes('location_ref')
          && formLocationConfirmed(current, scope) && !formLocationRepairUsed && !semanticRepairPending && !semanticRepairUsed) {
          if (unavailableRepairUsed) stop('SEMANTIC_TASK_REPAIR_REQUIRED');
          formLocationRepairUsed = true;
          input.push({ role: 'user', content: JSON.stringify({ type: 'confirmed_location_repair', attempts_remaining: 1,
            instruction: 'The service location the user selected in the form is already confirmed in working_task. Do not ask for the location again. Ask only for other genuinely missing information, or continue the task.' }) });
          emit('clarification_repair_requested', trace);
          mode = 'tool'; continue;
        }
        if(suppliedNeedsRejected&&decision.status==='clarification'
          &&['Are there any specific requirements for the work?','What specific requirements do you have?'].includes(decision.clarification.question)){
          if(clarificationRepairUsed||semanticRepairUsed||!semanticRepairPending||mode!=='tool')stop('SEMANTIC_TASK_REPAIR_REQUIRED');
          clarificationRepairUsed=true;
          input.push({role:'user',content:JSON.stringify({type:'needs_clarification_repair',attempts_remaining:1,invalid_fields:['needs'],
            instruction:'The current user already supplied exact preference details in the rejected proposal. This is a representation/provenance failure, not absence of requirements. Use the existing single semantic correction opportunity with eligible exact wording and preserved custom needs, or choose a truthful different material clarification/unavailable. No new tool-repair budget is granted; do not repeat a generic requirements question or force a recommendation.'})});
          emit('clarification_repair_requested',trace);
          continue;
        }
        const pending = current.state.metadata.pending_clarification;
        if (decision.status === 'clarification' && pending?.missing_fields.includes('needs')
          && /^yes[.!]?$/i.test(current.turn?.body.trim() || '')
          && decision.clarification.question === pending.question) {
          if (clarificationRepairUsed || unavailableRepairUsed) stop('CLARIFICATION_NO_PROGRESS');
          clarificationRepairUsed = true;
          input.push({ role: 'user', content: JSON.stringify({ type: 'clarification_repair', attempts_remaining: 1,
            instruction: 'The user acknowledged requirements but supplied no details. Ask for the actual requirement details using the task question library, without repeating the unchanged yes/no question or inventing requirements.' }) });
          emit('clarification_repair_requested', trace);
          mode = 'terminal'; continue;
        }
        if(decision.status==='pricing_analysis'){
          grounded=await pricing.select(decision,pricingRequest,
            {...scope,task_revision:current.state.metadata.revision},pricingRuntime);check();
        }
        if(['recommendations','no_match'].includes(decision.status)){
          emit('recommendation_decision_received',{...trace,selected_count:decision.recommendations.length});
          try{
            if(typeof validateDecision!=='function')stop('RECOMMENDATION_GROUNDING_FAILED');
            emit('recommendation_grounding_started',trace);
            grounded=await validateDecision(decision,{...scope,task_revision:current.state.metadata.revision});check();
            emit('recommendation_grounding_completed',{...trace,selected_count:grounded.selected.length,
              candidate_count:grounded.candidateCount,search_complete:grounded.searchComplete});
          }catch(error){
            check();
            if(Array.isArray(error.issues))groundingIssues.push(...error.issues.slice(0,20));
            emit('recommendation_grounding_failed',{...trace,code:'RECOMMENDATION_GROUNDING_FAILED'});
            if(!unavailableRepairUsed&&decision.status==='recommendations'&&error instanceof AppError&&error.code==='RECOMMENDATION_GROUNDING_FAILED'
              &&error.issues?.length>0&&error.issues.every(issue=>issue.code==='AVAILABILITY_EVIDENCE_REQUIRED'
                &&Array.isArray(issue.path)&&issue.path.length===2&&issue.path[0]==='recommendations'
                &&Number.isInteger(issue.path[1])&&issue.path[1]>=0&&issue.path[1]<decision.recommendations.length)){
              // Share the existing one-per-turn factual replan budget. The model
              // chooses its investigation and selection; the server issues no tool.
              if(factualReplans)stop('SCHEDULE_EVIDENCE_REPLAN_EXHAUSTED');
              factualReplans++;
              const issues=error.issues.map(issue=>({code:'AVAILABILITY_EVIDENCE_REQUIRED',path:issue.path}));
              input.push({role:'user',content:JSON.stringify({type:'factual_replan',issues,
                instruction:'The selected recommendation cannot yet be grounded because current availability evidence for the confirmed task interval is missing. Gather the factual evidence needed for any providers you still intend to recommend, then reconsider the final decision. Provider selection and order remain yours; unknown or no_overlap may be truthful optional-schedule fallbacks, but cannot satisfy hard overlap.'})});
              emit('recommendation_replan_requested',{...trace,code:'AVAILABILITY_EVIDENCE_REQUIRED'});
              mode='tool';continue;
            }
            if(decision.status==='no_match'&&!unavailableRepairUsed){
              // Additional retrieval is a separate one-time factual replan, not
              // a selection repair or a backend-issued business/tool action.
              if(factualReplans)stop('NO_MATCH_EVIDENCE_REPLAN_EXHAUSTED');
              if(error instanceof AppError&&error.code==='RECOMMENDATION_GROUNDING_FAILED'
                &&error.issues?.length===1&&error.issues[0].code==='BASE_SEARCH_REQUIRED'){
                factualReplans++;
                input.push({role:'user',content:JSON.stringify({type:'factual_replan',issues:[{code:'BASE_SEARCH_REQUIRED',path:[]}]})});
                emit('no_match_replan_requested',{...trace,code:'BASE_SEARCH_REQUIRED'});
                mode='tool';continue;
              }
            }
            if(repairs++>=1)stop('RECOMMENDATION_GROUNDING_FAILED');
            const issues=Array.isArray(error.issues)?error.issues:[{code:'GROUNDING_UNAVAILABLE',path:[]}];
            input.push({role:'user',content:JSON.stringify({type:'decision_repair',issues})});
            emit('recommendation_repair_requested',trace);
            mode='terminal';continue;
          }
        }
        check();
        metadata.duration_ms = Date.now()-started;
        await onMetadata(metadata); check();
        if (decision.status==='clarification') emit('clarification_requested',trace);
        emit('turn_completed',{...trace,duration_ms:metadata.duration_ms,terminal_status:decision.status,
          decision_branch:pricingEnabled?'pricing_enhanced':'native'});
        return { decision, grounded, state:current.state, metadata };
      }
    } catch (error) {
      const code = error instanceof AppError ? error.code : 'AI_V3_UNAVAILABLE';
      const diagnostic = require('../schemas/sdk-failure.schema').sdkFailureSchema.safeParse(error?.sdkFailure);
      if (diagnostic.success) metadata.sdk_failure = diagnostic.data;
      metadata.stop_code = /^[A-Z][A-Z0-9_]{0,79}$/.test(code) ? code : 'AI_V3_UNAVAILABLE';
      metadata.duration_ms=Date.now()-started;
      await onMetadata(metadata).catch(()=>{});
      emit('turn_failed',{...trace,code:metadata.stop_code,duration_ms:metadata.duration_ms,
        ...(diagnostic.success ? { sdk_failure: diagnostic.data } : {})});
      throw new AppError(code === 'AI_V3_TIMEOUT' ? 504 : 503,metadata.stop_code,'AI turn could not complete safely.');
    } finally { input.length=0; } // Opaque continuation is not retained across turns.
  };
}
module.exports = { createReasoningLoop };
