-- AI V3 Phase 1: authenticated conversations in a single AI-serving Node process.
-- The existing runner wraps this file and its checksum in one transaction.
-- No inference, worker, evidence table, guest identity or legacy ranking dependency.

CREATE TABLE ai_conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    creation_request_id UUID NOT NULL,
    creation_request_hash CHAR(64) NOT NULL,
    task_state JSONB NOT NULL DEFAULT '{}',
    state_revision INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ai_conversations_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT ai_conversations_creation_unique UNIQUE (user_id, creation_request_id),
    CONSTRAINT ai_conversations_hash_check CHECK (creation_request_hash ~ '^[a-f0-9]{64}$'),
    CONSTRAINT ai_conversations_state_check CHECK (jsonb_typeof(task_state) = 'object' AND state_revision >= 0)
);

CREATE TABLE ai_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL,
    turn_id UUID,
    sequence_no BIGINT NOT NULL,
    role VARCHAR(12) NOT NULL,
    body TEXT,
    structured_content JSONB,
    client_request_id UUID,
    request_hash CHAR(64),
    processing_status VARCHAR(16),
    input_revision INTEGER,
    task_snapshot JSONB,
    execution_metadata JSONB,
    error_code VARCHAR(80),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ,
    CONSTRAINT ai_messages_conversation_fk FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE CASCADE,
    CONSTRAINT ai_messages_identity_unique UNIQUE (id, conversation_id),
    CONSTRAINT ai_messages_sequence_unique UNIQUE (conversation_id, sequence_no),
    CONSTRAINT ai_messages_turn_fk FOREIGN KEY (turn_id, conversation_id) REFERENCES ai_messages(id, conversation_id) ON DELETE CASCADE,
    CONSTRAINT ai_messages_sequence_check CHECK (sequence_no > 0),
    CONSTRAINT ai_messages_content_check CHECK (structured_content IS NULL OR jsonb_typeof(structured_content) = 'object'),
    CONSTRAINT ai_messages_role_check CHECK (
        (role = 'user' AND turn_id IS NULL AND client_request_id IS NOT NULL
         AND request_hash IS NOT NULL AND request_hash ~ '^[a-f0-9]{64}$'
         AND input_revision IS NOT NULL AND input_revision >= 0
         AND task_snapshot IS NOT NULL AND jsonb_typeof(task_snapshot) = 'object'
         AND execution_metadata IS NOT NULL AND jsonb_typeof(execution_metadata) = 'object'
         AND body IS NOT NULL AND length(btrim(body)) > 0
         AND processing_status IS NOT NULL AND processing_status IN ('processing', 'completed', 'failed', 'interrupted')
         AND ((processing_status = 'processing' AND finished_at IS NULL)
           OR (processing_status <> 'processing' AND finished_at IS NOT NULL)))
        OR
        (role = 'assistant' AND turn_id IS NOT NULL AND structured_content IS NOT NULL
         AND jsonb_typeof(structured_content) = 'object' AND finished_at IS NOT NULL
         AND client_request_id IS NULL AND request_hash IS NULL AND processing_status IS NULL
         AND input_revision IS NULL AND task_snapshot IS NULL AND execution_metadata IS NULL AND error_code IS NULL)
    )
);

CREATE TABLE ai_tool_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL,
    turn_id UUID NOT NULL,
    call_id VARCHAR(160) NOT NULL,
    tool_name VARCHAR(80) NOT NULL,
    tool_version VARCHAR(40) NOT NULL,
    task_revision INTEGER NOT NULL,
    arguments JSONB NOT NULL,
    result JSONB,
    status VARCHAR(16) NOT NULL,
    error_code VARCHAR(80),
    duration_ms INTEGER,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ,
    CONSTRAINT ai_tool_events_conversation_fk FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE CASCADE,
    CONSTRAINT ai_tool_events_turn_fk FOREIGN KEY (turn_id, conversation_id) REFERENCES ai_messages(id, conversation_id) ON DELETE CASCADE,
    CONSTRAINT ai_tool_events_call_unique UNIQUE (turn_id, call_id),
    CONSTRAINT ai_tool_events_names_check CHECK (length(btrim(call_id)) > 0 AND length(btrim(tool_name)) > 0 AND length(btrim(tool_version)) > 0),
    CONSTRAINT ai_tool_events_revision_check CHECK (task_revision >= 0),
    CONSTRAINT ai_tool_events_duration_check CHECK (duration_ms IS NULL OR duration_ms >= 0),
    CONSTRAINT ai_tool_events_arguments_check CHECK (jsonb_typeof(arguments) = 'object'),
    CONSTRAINT ai_tool_events_result_check CHECK (result IS NULL OR jsonb_typeof(result) = 'object'),
    CONSTRAINT ai_tool_events_status_check CHECK (
        status IN ('processing', 'completed', 'failed', 'interrupted')
        AND ((status = 'processing' AND finished_at IS NULL) OR (status <> 'processing' AND finished_at IS NOT NULL))
        AND (status <> 'completed' OR (result IS NOT NULL AND jsonb_typeof(result) = 'object'))
    )
);

CREATE INDEX ai_conversations_owner_updated_idx ON ai_conversations (user_id, updated_at DESC);
CREATE UNIQUE INDEX ai_messages_request_idx ON ai_messages (conversation_id, client_request_id) WHERE role = 'user';
CREATE UNIQUE INDEX ai_messages_processing_idx ON ai_messages (conversation_id) WHERE role = 'user' AND processing_status = 'processing';
CREATE UNIQUE INDEX ai_messages_assistant_idx ON ai_messages (conversation_id, turn_id) WHERE role = 'assistant';
CREATE INDEX ai_messages_turn_idx ON ai_messages (turn_id) WHERE turn_id IS NOT NULL;
CREATE INDEX ai_tool_events_conversation_turn_idx ON ai_tool_events (conversation_id, turn_id, started_at);

-- Composite foreign keys enforce conversation scope. These immediate constraint
-- triggers also ensure the originating row is a user, never another assistant.
CREATE OR REPLACE FUNCTION ai_v3_check_user_turn()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_TABLE_NAME = 'ai_messages' AND TG_OP = 'UPDATE' THEN
        IF NEW.role <> OLD.role THEN
            RAISE EXCEPTION 'AI message role is immutable' USING ERRCODE = '23514';
        END IF;
    END IF;
    IF NEW.turn_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM ai_messages
        WHERE id = NEW.turn_id AND conversation_id = NEW.conversation_id AND role = 'user'
    ) THEN
        RAISE EXCEPTION 'AI origin must be a user turn in the same conversation' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ai_conversations_set_updated_at
BEFORE UPDATE ON ai_conversations
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE CONSTRAINT TRIGGER ai_messages_user_turn_check
AFTER INSERT OR UPDATE ON ai_messages
FOR EACH ROW EXECUTE FUNCTION ai_v3_check_user_turn();

CREATE CONSTRAINT TRIGGER ai_tool_events_user_turn_check
AFTER INSERT OR UPDATE ON ai_tool_events
FOR EACH ROW EXECUTE FUNCTION ai_v3_check_user_turn();
