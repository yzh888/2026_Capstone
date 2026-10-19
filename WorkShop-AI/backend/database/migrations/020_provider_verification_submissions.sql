CREATE TABLE provider_verification_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by_user_id UUID,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  rejection_reason TEXT,

  CONSTRAINT provider_verification_submissions_provider_fk
    FOREIGN KEY (provider_id)
    REFERENCES providers (id)
    ON DELETE RESTRICT,

  CONSTRAINT provider_verification_submissions_reviewer_fk
    FOREIGN KEY (reviewed_by_user_id)
    REFERENCES users (id)
    ON DELETE RESTRICT,

  CONSTRAINT provider_verification_submissions_provider_id_id_unique
    UNIQUE (provider_id, id),

  CONSTRAINT provider_verification_submissions_status_check
    CHECK (status IN ('pending', 'verified', 'rejected')),

  CONSTRAINT provider_verification_submissions_review_note_check
    CHECK (review_note IS NULL OR BTRIM(review_note) <> ''),

  CONSTRAINT provider_verification_submissions_decision_check
    CHECK (
      (
        status = 'pending'
        AND reviewed_by_user_id IS NULL
        AND reviewed_at IS NULL
        AND rejection_reason IS NULL
      )
      OR
      (
        status = 'verified'
        AND reviewed_by_user_id IS NOT NULL
        AND reviewed_at IS NOT NULL
        AND rejection_reason IS NULL
      )
      OR
      (
        status = 'rejected'
        AND reviewed_by_user_id IS NOT NULL
        AND reviewed_at IS NOT NULL
        AND rejection_reason IS NOT NULL
        AND BTRIM(rejection_reason) <> ''
      )
    ),

  CONSTRAINT provider_verification_submissions_review_time_check
    CHECK (reviewed_at IS NULL OR reviewed_at >= submitted_at)
);

-- Two simultaneous requests cannot create two pending submissions
-- for the same provider. Earlier decided submissions remain as history.
CREATE UNIQUE INDEX provider_verification_one_pending_per_provider_idx
  ON provider_verification_submissions (provider_id)
  WHERE status = 'pending';

CREATE INDEX provider_verification_submissions_queue_idx
  ON provider_verification_submissions
    (status, submitted_at DESC, id DESC);

CREATE INDEX provider_verification_submissions_history_idx
  ON provider_verification_submissions
    (provider_id, submitted_at DESC, id DESC);

CREATE INDEX provider_verification_submissions_reviewer_idx
  ON provider_verification_submissions (reviewed_by_user_id)
  WHERE reviewed_by_user_id IS NOT NULL;

-- Composite foreign keys below enforce that every submitted credential
-- belongs to the same provider as the submission.
ALTER TABLE provider_credentials
  ADD CONSTRAINT provider_credentials_provider_id_id_unique
  UNIQUE (provider_id, id);

CREATE TABLE provider_verification_submission_credentials (
  submission_id UUID NOT NULL,
  provider_id UUID NOT NULL,
  credential_id UUID NOT NULL,
  replaces_credential_id UUID,

  CONSTRAINT provider_verification_submission_credentials_pk
    PRIMARY KEY (submission_id, credential_id),

  CONSTRAINT provider_verification_submission_credentials_submission_fk
    FOREIGN KEY (provider_id, submission_id)
    REFERENCES provider_verification_submissions (provider_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT provider_verification_submission_credentials_credential_fk
    FOREIGN KEY (provider_id, credential_id)
    REFERENCES provider_credentials (provider_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT provider_verification_submission_credentials_replacement_fk
    FOREIGN KEY (provider_id, replaces_credential_id)
    REFERENCES provider_credentials (provider_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT provider_verification_submission_credentials_one_replacement
    UNIQUE (submission_id, replaces_credential_id),

  CONSTRAINT provider_verification_submission_credentials_not_self_replacement
    CHECK (
      replaces_credential_id IS NULL
      OR replaces_credential_id <> credential_id
    )
);

CREATE INDEX provider_verification_submission_credentials_provider_idx
  ON provider_verification_submission_credentials (provider_id, submission_id);

CREATE INDEX provider_verification_submission_credentials_credential_idx
  ON provider_verification_submission_credentials (credential_id);

CREATE INDEX provider_verification_submission_credentials_replacement_idx
  ON provider_verification_submission_credentials (replaces_credential_id)
  WHERE replaces_credential_id IS NOT NULL;