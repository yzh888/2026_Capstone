const { z } = require('zod');
const { getPool } = require('../../config/database');
const { requireActiveCustomer } = require('../http/ownership');
const { AppError } = require('../../utils/app-error');
const { taskStateSchema } = require('../schemas/task-state.schema');
const { validateToolResult } = require('../schemas/tool-results.schemas');

// Separate from the private recovery listing. Pricing JSONB is excluded by SQL
// before an evidence reader can materialize it; keep this six-tool list closed.
const LEGACY_EVIDENCE_SQL = `SELECT e.id,e.conversation_id,e.turn_id,e.tool_name,e.tool_version,
  e.task_revision,e.arguments,e.status,e.result
  FROM ai_tool_events e JOIN ai_conversations c ON c.id=e.conversation_id
  JOIN ai_messages m ON m.id=e.turn_id AND m.conversation_id=e.conversation_id
  WHERE e.conversation_id=$1 AND e.turn_id=$2 AND c.user_id=$3 AND m.role='user'
    AND e.tool_name IN ('get_service_categories','resolve_location','update_task_state',
      'search_providers','get_provider_details','check_provider_availability')
  ORDER BY e.started_at,e.id`;

const object = z.record(z.string(), z.unknown());
const eventSchema = z.object({
  conversation_id: z.string().uuid(), turn_id: z.string().uuid(),
  call_id: z.string().min(1).max(160), tool_name: z.string().min(1).max(80),
  tool_version: z.string().min(1).max(40), task_revision: z.number().int().nonnegative(),
  arguments: object,
}).strict();
const completionSchema = z.object({
  status: z.enum(['completed', 'failed', 'interrupted']),
  result: object.nullable(), error_code: z.string().min(1).max(80).nullable(),
  duration_ms: z.number().int().nonnegative(),
}).strict().refine((v) => v.status !== 'completed' || v.result !== null, 'Completed events require a result.');

function boundedJson(value) {
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > 65536) {
    throw new Error('AI event JSON exceeds 64 KiB.');
  }
}

function createToolEventRepository() {
  return {
    async scope(scope, client, lock = false, allowExpired = false) {
      await requireActiveCustomer(scope.user_id, client);
      const r = await client.query(
        "SELECT m.* FROM ai_conversations c JOIN ai_messages m ON m.conversation_id=c.id WHERE c.id=$1 AND c.user_id=$2 AND m.id=$3 AND m.role='user' AND m.processing_status='processing'" +
        (allowExpired ? '' : " AND (m.execution_metadata->>'deadline_at')::timestamptz>clock_timestamp()") +
        (lock ? ' FOR UPDATE OF c,m' : ''), [scope.conversation_id, scope.user_id, scope.turn_id]);
      if (!r.rows[0]) throw new AppError(404, 'TURN_NOT_ACTIVE', 'Owned live originating turn is required.');
      return r.rows[0];
    },
    async findCall(scope, client) {
      return (await client.query('SELECT * FROM ai_tool_events WHERE conversation_id=$1 AND turn_id=$2 AND call_id=$3',
        [scope.conversation_id, scope.turn_id, scope.call_id])).rows[0] || null;
    },
    async countCall(scope, client) {
      await client.query("UPDATE ai_messages SET execution_metadata=jsonb_set(execution_metadata,'{tool_calls}',to_jsonb(COALESCE((execution_metadata->>'tool_calls')::integer,0)+1)) WHERE conversation_id=$1 AND id=$2 AND role='user' AND processing_status='processing'", [scope.conversation_id, scope.turn_id]);
    },
    async saveWorking(scope, state, client) {
      taskStateSchema.parse(state);
      if (state.metadata.revision !== scope.task_revision + 1) throw new Error('Working revision must increment once.');
      return (await client.query("UPDATE ai_messages SET task_snapshot=$4 WHERE conversation_id=$1 AND id=$2 AND role='user' AND processing_status='processing' AND (task_snapshot->'metadata'->>'revision')::integer=$3 AND (execution_metadata->>'deadline_at')::timestamptz>clock_timestamp() RETURNING id", [scope.conversation_id, scope.turn_id, scope.task_revision, state])).rowCount === 1;
    },
    async finishValidated(event, envelope, duration, client) {
      const result = validateToolResult(envelope);
      if (event.id !== result.tool_event_id || event.tool_name !== result.tool_name || event.tool_version !== result.tool_version || event.task_revision !== result.task_revision) throw new Error('Event envelope identity mismatch.');
      return this.finish(event.id, event.conversation_id, event.turn_id, {
        status: result.status === 'error' ? 'failed' : 'completed', result,
        error_code: result.error?.code || null, duration_ms: duration,
      }, client);
    },
    async insert(input, client) {
      const event = eventSchema.parse(input);
      boundedJson(event.arguments);
      // Caller holds the conversation lock; only a live originating user turn can write.
      const r = await client.query(
        "INSERT INTO ai_tool_events (conversation_id,turn_id,call_id,tool_name,tool_version,task_revision,arguments,status) SELECT $1,$2,$3,$4,$5,$6,$7,'processing' FROM ai_messages WHERE id=$2 AND conversation_id=$1 AND role='user' AND processing_status='processing' AND (execution_metadata->>'deadline_at')::timestamptz>clock_timestamp() RETURNING *",
        [event.conversation_id, event.turn_id, event.call_id, event.tool_name, event.tool_version, event.task_revision, event.arguments]);
      return r.rows[0] || null;
    },
    async finish(id, conversationId, turnId, input, client) {
      const value = completionSchema.parse(input);
      boundedJson(value.result);
      const r = await client.query(
        "UPDATE ai_tool_events e SET status=$4,result=$5,error_code=$6,duration_ms=$7,finished_at=NOW() FROM ai_messages m WHERE e.id=$1 AND e.conversation_id=$2 AND e.turn_id=$3 AND e.status='processing' AND m.id=e.turn_id AND m.conversation_id=e.conversation_id AND m.role='user' AND m.processing_status='processing' AND ($4<>'completed' OR (m.execution_metadata->>'deadline_at')::timestamptz>clock_timestamp()) RETURNING e.*",
        [id, conversationId, turnId, value.status, value.result, value.error_code, value.duration_ms]);
      // Terminal rows cannot be overwritten, including their completed result.
      return r.rows[0] || null;
    },
    async listLegacyEvidence(scope, client) {
      if (!client || typeof client.query !== 'function') throw new TypeError('Owned evidence client required.');
      const values = [scope.conversation_id, scope.turn_id, scope.user_id].map(value => z.string().uuid().parse(value));
      return (await client.query(LEGACY_EVIDENCE_SQL, values)).rows;
    },
    // Private internal listing; never use for model/history/public evidence.
    async list(conversationId, turnId, client) {
      return (await (client || getPool()).query(
        'SELECT * FROM ai_tool_events WHERE conversation_id=$1 AND turn_id=$2 ORDER BY started_at,id',
        [conversationId, turnId])).rows;
    },
    async interruptProcessing(client, conversationId = null) {
      const r = await client.query(
        "UPDATE ai_tool_events SET status='interrupted',error_code='AI_V3_INTERRUPTED',finished_at=NOW() WHERE status='processing'" +
        (conversationId ? ' AND conversation_id=$1' : ''), conversationId ? [conversationId] : []);
      return r.rowCount;
    },
  };
}

module.exports = { createToolEventRepository, LEGACY_EVIDENCE_SQL };
