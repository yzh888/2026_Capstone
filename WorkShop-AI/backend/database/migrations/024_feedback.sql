CREATE TABLE feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  type VARCHAR(20) NOT NULL,
  subject VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  admin_response TEXT,
  handled_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT feedback_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT feedback_handler_fk
    FOREIGN KEY (handled_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT feedback_type_check
    CHECK (type IN ('complaint', 'suggestion', 'other')),
  CONSTRAINT feedback_subject_check
    CHECK (BTRIM(subject) <> ''),
  CONSTRAINT feedback_description_check
    CHECK (BTRIM(description) <> '' AND CHAR_LENGTH(description) <= 5000),
  CONSTRAINT feedback_status_check
    CHECK (status IN ('pending', 'in_progress', 'resolved')),
  CONSTRAINT feedback_admin_response_check
    CHECK (
      admin_response IS NULL
      OR (BTRIM(admin_response) <> '' AND CHAR_LENGTH(admin_response) <= 5000)
    ),
  CONSTRAINT feedback_handling_check
    CHECK (handled_by IS NOT NULL OR (status = 'pending' AND admin_response IS NULL))
);

CREATE INDEX idx_feedback_user_created
  ON feedback (user_id, created_at DESC, id DESC);
CREATE INDEX idx_feedback_created
  ON feedback (created_at DESC, id DESC);
CREATE INDEX idx_feedback_status_created
  ON feedback (status, created_at DESC, id DESC);
CREATE INDEX idx_feedback_type_created
  ON feedback (type, created_at DESC, id DESC);
CREATE INDEX idx_feedback_handler
  ON feedback (handled_by)
  WHERE handled_by IS NOT NULL;

CREATE OR REPLACE FUNCTION validate_feedback_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = NEW.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'pending'
     AND NEW.status IN ('in_progress', 'resolved') THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'in_progress'
     AND NEW.status = 'resolved' THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION
    'Invalid feedback status transition: % to %',
    OLD.status,
    NEW.status
    USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER feedback_validate_status_transition
BEFORE UPDATE OF status ON feedback
FOR EACH ROW EXECUTE FUNCTION validate_feedback_status_transition();

CREATE TRIGGER feedback_set_updated_at
BEFORE UPDATE ON feedback
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
