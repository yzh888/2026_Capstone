const { randomUUID } = require('node:crypto');
const { registry } = require('./registry');
const { toolScopeSchema } = require('../schemas/tool-arguments.schemas');
const { taskStateSchema } = require('../schemas/task-state.schema');
const { validateToolResult } = require('../schemas/tool-results.schemas');
const { requestHash } = require('../orchestration/conversation-state');
const { loadEvidenceLedger, toolContext } = require('../orchestration/evidence-ledger');
const { createToolEventRepository } = require('../repositories/tool-event.repository');
const { createCatalogRepository } = require('../repositories/catalog.repository');
const { createProviderEvidenceRepository } = require('../repositories/provider-evidence.repository');
const { createAvailabilityRepository } = require('../repositories/availability.repository');
const { withTransaction } = require('../../config/database');
const { AppError } = require('../../utils/app-error');
const { getAiServiceCatalogue, AI_CATEGORY_PAGE_LIMIT } = require('./get-ai-service-catalogue');
const { getAiProviderSearch, AI_PROVIDER_PAGE_LIMIT } = require('./get-ai-provider-search');
const { bindModelTask } = require('./bind-model-task');
function createToolDispatcher({ transaction = withTransaction, locationService } = {}) {
  if (!locationService || ['resolveReference', 'issueLocation', 'issuePoint', 'readCursor', 'issueCursor'].some(name => typeof locationService[name] !== 'function')) {
    throw new Error('An explicitly constructed reference service is required.');
  }
  const repository = createToolEventRepository();
  const catalog = createCatalogRepository(), providers = createProviderEvidenceRepository(), availability = createAvailabilityRepository();
  const fail = (code) => { throw new AppError(409, code, 'Internal tool request cannot be completed.'); };
  const bounded = (work) => transaction(async client => {
    await client.query("SET LOCAL statement_timeout='5s'");
    await client.query("SET LOCAL lock_timeout='5s'");
    return work(client);
  });
  async function dispatch(name, input, scopeInput, handler) {
      if (!Object.hasOwn(registry, name) || typeof registry[name].handler !== 'function') fail('UNKNOWN_TOOL');
      const entry = registry[name], args = entry.arguments.parse(input), scope = toolScopeSchema.parse(scopeInput);
      if (('task_revision' in args && args.task_revision !== scope.task_revision)
        || ('expected_revision' in args && args.expected_revision !== scope.task_revision)) fail('STALE_TASK_REVISION');
      const event = await bounded(async client => {
        const turn = await repository.scope(scope, client, true);
        const existing = await repository.findCall(scope, client);
        if (existing) {
          if (existing.tool_name !== name || existing.task_revision !== scope.task_revision
            || requestHash(existing.arguments) !== requestHash(args)) fail('TOOL_CALL_CONFLICT');
          if (existing.status === 'processing') fail('TOOL_CALL_IN_PROGRESS');
          return existing;
        }
        if (taskStateSchema.parse(turn.task_snapshot).metadata.revision !== scope.task_revision) fail('STALE_TASK_REVISION');
        if (Number(turn.execution_metadata.tool_calls || 0) >= 20) fail('TOOL_CALL_LIMIT');
        const created = await repository.insert({ conversation_id: scope.conversation_id, turn_id: scope.turn_id,
          call_id: scope.call_id, tool_name: name, tool_version: entry.version, task_revision: scope.task_revision, arguments: args }, client);
        if (!created) fail('TURN_DEADLINE_EXCEEDED');
        await repository.countCall(scope, client);
        return created;
      });
      if (event.status !== 'processing') return validateToolResult(event.result);
      const started = Date.now();
      const errorEnvelope = (code, retryable = false) => {
        const observed = new Date().toISOString();
        return validateToolResult({ tool_event_id: event.id, tool_name: name, tool_version: entry.version,
          status: 'error', task_revision: scope.task_revision, observed_at: observed,
          expires_at: new Date(Date.parse(observed) + entry.ttl_ms).toISOString(),
          data: null, evidence: [], error: { code, retryable, invalid_fields: [] } });
      };
      try {
        return await bounded(async client => {
          const turn = await repository.scope(scope, client, true);
          const state = taskStateSchema.parse(turn.task_snapshot);
          if (state.metadata.revision !== scope.task_revision) fail('STALE_TASK_REVISION');
          await client.query('SAVEPOINT tool_handler');
          try {
            const ledger = await loadEvidenceLedger(scope, repository, client);
            const queryHash = requestHash(toolContext(scope, state, args)), evidence = [];
            const observed = new Date().toISOString();
            const ctx = { scope, state, turn, client, catalog, providers, availability, locationService, ledger, fail, queryHash,
              async eligibleDetails(ids, services) {
                const location = await locationService.resolveReference(state.location_ref, scope, catalog, client);
                return providers.details(ids, services, state, location, client);
              },
              cursorContext: (value) => toolContext(scope, state, value),
              checkpoint: () => evidence.length,
              restore: (length) => { evidence.length = length; },
              checkDeadline: () => { if (Date.now() >= Date.parse(turn.execution_metadata.deadline_at)) fail('TURN_DEADLINE_EXCEEDED'); },
              validatePage: (output, checkpoint) => validateToolResult({ tool_event_id: event.id, tool_name: name,
                tool_version: entry.version, status: output.empty ? 'empty' : 'ok', task_revision: scope.task_revision,
                observed_at: observed, expires_at: new Date(Date.parse(observed) + entry.ttl_ms).toISOString(),
                data: output.data, evidence: evidence.slice(checkpoint), error: null }),
              fits: (data) => Buffer.byteLength(JSON.stringify({ data, evidence }), 'utf8') <= 60000,
              fact(path, value, source, epistemic = 'database_record') {
                const id = randomUUID();
                evidence.push({ id, provider_id: source.provider || null, service_id: source.service || null,
                  source_table: source.table, source_record_id: source.id, source_updated_at: source.updated?.toISOString() || null,
                  fact_path: path, fact_value: value, epistemic_status: epistemic, query_context_hash: queryHash });
                return id;
              } };
            const output = await (handler || entry.handler)(args, ctx);
            const result = validateToolResult({ tool_event_id: event.id, tool_name: name, tool_version: entry.version,
              status: output.empty ? 'empty' : 'ok', task_revision: scope.task_revision, observed_at: observed,
              expires_at: new Date(Date.parse(observed) + entry.ttl_ms).toISOString(), data: output.data, evidence, error: null });
            if (output.workingState && !await repository.saveWorking(scope, output.workingState, client)) fail('TURN_DEADLINE_EXCEEDED');
            if (!await repository.finishValidated(event, result, Date.now() - started, client)) fail('TURN_DEADLINE_EXCEEDED');
            await client.query('RELEASE SAVEPOINT tool_handler');
            return result;
          } catch (error) {
            await client.query('ROLLBACK TO SAVEPOINT tool_handler');
            const result = errorEnvelope(error instanceof AppError ? error.code : 'TOOL_EXECUTION_FAILED', error.code === '57014');
            if (!await repository.finishValidated(event, result, Date.now() - started, client)) fail('TURN_NOT_ACTIVE');
            return result;
          }
        });
      } catch (error) {
        const result = errorEnvelope(error instanceof AppError ? error.code : 'TOOL_EXECUTION_FAILED', error.code === '57014');
        await bounded(async client => {
          await repository.scope(scope, client, true, true);
          if (!await repository.finishValidated(event, result, Date.now() - started, client)) fail('TURN_NOT_ACTIVE');
        });
        return result;
      }
  }
  return Object.freeze({
    dispatch: (name, input, scope) => dispatch(name, input, scope),
    async dispatchModel(name, input, scope) {
      if (!Object.hasOwn(registry, name)) fail('UNKNOWN_TOOL');
      const semantic = registry[name].modelArguments.parse(input);
      const ownedScope = toolScopeSchema.parse(scope);
      const args = await bounded(async client => {
        const turn = await repository.scope(ownedScope, client, true);
        const state = taskStateSchema.parse(turn.task_snapshot);
        if (state.metadata.revision !== ownedScope.task_revision) fail('STALE_TASK_REVISION');
        if (name === 'update_task_state') return bindModelTask(semantic.task, {
          scope: ownedScope, turn, state, client, catalog, locationService, fail,
          ledger: await loadEvidenceLedger(ownedScope, repository, client),
          checkDeadline: () => { if (Date.now() >= Date.parse(turn.execution_metadata.deadline_at)) fail('TURN_DEADLINE_EXCEEDED'); },
        });
        if (name === 'get_service_categories') return { cursor: null, limit: AI_CATEGORY_PAGE_LIMIT };
        if (name === 'search_providers') return { ...semantic, task_revision: state.metadata.revision, cursor: null, limit: AI_PROVIDER_PAGE_LIMIT };
        if (['get_provider_details', 'check_provider_availability'].includes(name)) return { ...semantic, task_revision: state.metadata.revision };
        return semantic;
      });
      // Admission/execution recheck the locked revision after binding; a concurrent
      // update cannot turn this semantic proposal into an overwrite of newer state.
      return dispatch(name, args, ownedScope, name === 'get_service_categories' ? getAiServiceCatalogue
        : name === 'search_providers' ? getAiProviderSearch : undefined);
    },
  });
}
module.exports = { createToolDispatcher };
