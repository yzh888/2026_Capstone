const { getPool } = require('../../config/database');
const { taskStateSchema } = require('../schemas/task-state.schema');

function createConversationRepository() {
  return {
    async findCreation(userId, requestId, client) {
      const r = await (client || getPool()).query(
        'SELECT * FROM ai_conversations WHERE user_id=$1 AND creation_request_id=$2', [userId, requestId]);
      return r.rows[0] || null;
    },
    async create(userId, requestId, hash, state, client) {
      taskStateSchema.parse(state);
      const r = await client.query(
        'INSERT INTO ai_conversations (user_id,creation_request_id,creation_request_hash,task_state) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id,creation_request_id) DO NOTHING RETURNING *',
        [userId, requestId, hash, state]);
      return r.rows[0] || this.findCreation(userId, requestId, client);
    },
    async findOwned(id, userId, client, lock = false) {
      const r = await (client || getPool()).query(
        'SELECT * FROM ai_conversations WHERE id=$1 AND user_id=$2' + (lock ? ' FOR UPDATE' : ''),
        [id, userId]);
      return r.rows[0] || null;
    },
    async commitState(id, userId, inputRevision, state, client, turnId) {
      taskStateSchema.parse(state);
      const r = await client.query(
        "UPDATE ai_conversations SET task_state=$4,state_revision=$5 WHERE id=$1 AND user_id=$2 AND state_revision=$3 AND EXISTS (SELECT 1 FROM ai_messages WHERE id=$6 AND conversation_id=$1 AND role='user' AND processing_status='processing' AND (execution_metadata->>'deadline_at')::timestamptz>clock_timestamp()) RETURNING *",
        [id, userId, inputRevision, state, state.metadata.revision, turnId]);
      return r.rows[0] || null;
    },
    async deleteOwned(id, userId, client) {
      return (await client.query('DELETE FROM ai_conversations WHERE id=$1 AND user_id=$2', [id, userId])).rowCount;
    },
  };
}

module.exports = { createConversationRepository };
