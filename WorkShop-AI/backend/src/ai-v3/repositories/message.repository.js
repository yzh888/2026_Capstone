const { getPool } = require('../../config/database');
const { taskStateSchema } = require('../schemas/task-state.schema');

function createMessageRepository() {
  return {
    async findRequest(conversationId, requestId, client) {
      const r = await (client || getPool()).query(
        "SELECT * FROM ai_messages WHERE conversation_id=$1 AND client_request_id=$2 AND role='user'", [conversationId, requestId]);
      return r.rows[0] || null;
    },
    async findTurn(conversationId, turnId, client, lock = false) {
      const r = await (client || getPool()).query(
        "SELECT * FROM ai_messages WHERE conversation_id=$1 AND id=$2 AND role='user'" + (lock ? ' FOR UPDATE' : ''),
        [conversationId, turnId]);
      return r.rows[0] || null;
    },
    async assistant(conversationId, turnId, client) {
      const r = await (client || getPool()).query(
        "SELECT * FROM ai_messages WHERE conversation_id=$1 AND turn_id=$2 AND role='assistant'", [conversationId, turnId]);
      return r.rows[0] || null;
    },
    async hasProcessing(conversationId, client) {
      const r = await (client || getPool()).query(
        "SELECT 1 FROM ai_messages WHERE conversation_id=$1 AND role='user' AND processing_status='processing' LIMIT 1", [conversationId]);
      return r.rowCount > 0;
    },
    async insertTurn(conversationId, body, hash, state, metadata, client) {
      taskStateSchema.parse(state);
      // Caller holds the conversation row lock for sequence allocation.
      const r = await client.query(
        "INSERT INTO ai_messages (conversation_id,sequence_no,role,body,structured_content,client_request_id,request_hash,processing_status,input_revision,task_snapshot,execution_metadata) SELECT $1,COALESCE(MAX(sequence_no),0)+1,'user',$2,$3,$4,$5,'processing',$6,$7,$8 FROM ai_messages WHERE conversation_id=$1 RETURNING *",
        [conversationId, body.text, { context: body.context, ...(body.pricing_selection?{pricing_selection:body.pricing_selection}:{}) }, body.client_request_id, hash, body.expected_revision, state, metadata]);
      return r.rows[0];
    },
    async userTurnCount(conversationId, client) {
      const r = await client.query("SELECT COUNT(*)::integer AS count FROM ai_messages WHERE conversation_id=$1 AND role='user'", [conversationId]);
      return r.rows[0].count;
    },
    async finish(conversationId, turnId, status, errorCode, client) {
      const r = await client.query(
        "UPDATE ai_messages SET processing_status=$3,error_code=$4,finished_at=NOW() WHERE conversation_id=$1 AND id=$2 AND role='user' AND processing_status='processing' AND ($3<>'completed' OR (execution_metadata->>'deadline_at')::timestamptz>clock_timestamp()) RETURNING *",
        [conversationId, turnId, status, errorCode]);
      return r.rows[0] || null;
    },
    async insertAssistant(conversationId, turnId, response, client) {
      const r = await client.query(
        "INSERT INTO ai_messages (conversation_id,turn_id,sequence_no,role,structured_content,finished_at) SELECT $1,$2,COALESCE(MAX(sequence_no),0)+1,'assistant',$3,NOW() FROM ai_messages WHERE conversation_id=$1 HAVING EXISTS (SELECT 1 FROM ai_messages WHERE id=$2 AND conversation_id=$1 AND role='user' AND processing_status='processing' AND (execution_metadata->>'deadline_at')::timestamptz>clock_timestamp()) RETURNING *",
        [conversationId, turnId, response]);
      return r.rows[0];
    },
    async list(conversationId, query, client) {
      const r = await (client || getPool()).query(
        'SELECT id,conversation_id,turn_id,sequence_no,role,body,structured_content,processing_status,error_code,created_at,finished_at FROM ai_messages WHERE conversation_id=$1 AND sequence_no>$2' +
        (query.turn_id ? ' AND (id=$4 OR turn_id=$4)' : '') + ' ORDER BY sequence_no LIMIT $3',
        query.turn_id ? [conversationId, query.cursor || '0', query.limit + 1, query.turn_id] : [conversationId, query.cursor || '0', query.limit + 1]);
      const more = r.rows.length > query.limit;
      const rows = r.rows.slice(0, query.limit);
      return { rows, nextCursor: more ? String(rows.at(-1).sequence_no) : null };
    },
    async interruptProcessing(client, conversationId = null) {
      const r = await client.query(
        "UPDATE ai_messages SET processing_status='interrupted',error_code='AI_V3_INTERRUPTED',finished_at=NOW() WHERE role='user' AND processing_status='processing'" +
        (conversationId ? ' AND conversation_id=$1' : ''), conversationId ? [conversationId] : []);
      return r.rowCount;
    },
  };
}

module.exports = { createMessageRepository };
