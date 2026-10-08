-- Draft proposal; not applied by db:migrate. Migration number is pending.
-- Tests apply this table only to a temporary schema.
-- One task per review; rating-only reviews use skipped / NO_REVIEW_TEXT.
-- The backend applies the risk threshold; NUMERIC keeps scores unrounded.

CREATE TABLE review_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  skip_reason VARCHAR(40),
  contract_version VARCHAR(20) NOT NULL,
  input_payload JSONB,
  sentiment VARCHAR(20),
  sentiment_score NUMERIC,
  complaints TEXT[] NOT NULL DEFAULT '{}',
  strengths TEXT[] NOT NULL DEFAULT '{}',
  fake_risk_score NUMERIC,
  is_suspicious BOOLEAN,
  service_reported_suspicious BOOLEAN,
  suspicious_reasons TEXT[] NOT NULL DEFAULT '{}',
  model_version VARCHAR(100),
  risk_threshold NUMERIC,
  risk_policy_version VARCHAR(50),
  attempt_count SMALLINT NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_expires_at TIMESTAMPTZ,
  claim_token UUID,
  last_error_code VARCHAR(60),
  analyzed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT review_analyses_review_unique UNIQUE (review_id),
  CONSTRAINT review_analyses_review_fk
    FOREIGN KEY (review_id) REFERENCES reviews (id) ON DELETE CASCADE,
  CONSTRAINT review_analyses_status_check
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'skipped')),
  CONSTRAINT review_analyses_skip_reason_check
    CHECK (
      (status = 'skipped' AND skip_reason IS NOT NULL AND skip_reason = 'NO_REVIEW_TEXT')
      OR (status <> 'skipped' AND skip_reason IS NULL)
    ),
  CONSTRAINT review_analyses_payload_check
    CHECK (status = 'skipped' OR input_payload IS NOT NULL),
  CONSTRAINT review_analyses_claim_check
    CHECK (
      (status = 'processing' AND claim_token IS NOT NULL AND lease_expires_at IS NOT NULL)
      OR (status <> 'processing' AND claim_token IS NULL AND lease_expires_at IS NULL)
    ),
  CONSTRAINT review_analyses_completed_result_check
    CHECK (
      status <> 'completed'
      OR (
        sentiment IS NOT NULL
        AND sentiment_score IS NOT NULL
        AND fake_risk_score IS NOT NULL
        AND is_suspicious IS NOT NULL
        AND model_version IS NOT NULL
        AND risk_threshold IS NOT NULL
        AND risk_policy_version IS NOT NULL
        AND analyzed_at IS NOT NULL
      )
    ),
  CONSTRAINT review_analyses_sentiment_check
    CHECK (sentiment IS NULL OR sentiment IN ('positive', 'negative', 'neutral', 'mixed')),
  CONSTRAINT review_analyses_sentiment_score_check
    CHECK (sentiment_score IS NULL OR sentiment_score BETWEEN 0 AND 1),
  CONSTRAINT review_analyses_fake_risk_score_check
    CHECK (fake_risk_score IS NULL OR fake_risk_score BETWEEN 0 AND 1),
  CONSTRAINT review_analyses_risk_threshold_check
    CHECK (risk_threshold IS NULL OR risk_threshold BETWEEN 0 AND 1),
  CONSTRAINT review_analyses_model_version_nonempty_check
    CHECK (model_version IS NULL OR BTRIM(model_version) <> ''),
  CONSTRAINT review_analyses_attempt_count_check
    CHECK (attempt_count >= 0)
);

CREATE INDEX review_analyses_pending_due_idx
  ON review_analyses (next_attempt_at)
  WHERE status = 'pending';

CREATE INDEX review_analyses_processing_lease_idx
  ON review_analyses (lease_expires_at)
  WHERE status = 'processing';

CREATE TRIGGER review_analyses_set_updated_at
BEFORE UPDATE ON review_analyses
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
