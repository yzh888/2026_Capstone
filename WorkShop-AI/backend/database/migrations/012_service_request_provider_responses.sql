ALTER TABLE service_requests
  ADD COLUMN provider_response_status VARCHAR(30) NOT NULL DEFAULT 'pending',
  ADD COLUMN provider_response_note TEXT,
  ADD COLUMN provider_response_updated_at TIMESTAMPTZ;

ALTER TABLE service_requests
  ADD CONSTRAINT service_requests_provider_response_status_check
    CHECK (
      provider_response_status IN (
        'pending',
        'needs_information',
        'declined'
      )
    ),
  ADD CONSTRAINT service_requests_provider_response_note_nonempty_check
    CHECK (
      provider_response_note IS NULL
      OR BTRIM(provider_response_note) <> ''
    ),
  ADD CONSTRAINT service_requests_provider_response_time_check
    CHECK (
      (
        provider_response_status = 'pending'
        AND provider_response_updated_at IS NULL
      )
      OR
      (
        provider_response_status IN ('needs_information', 'declined')
        AND provider_response_updated_at IS NOT NULL
      )
    );

CREATE INDEX service_requests_provider_response_idx
  ON service_requests (
    provider_id,
    provider_response_status,
    created_at DESC
  )
  WHERE provider_id IS NOT NULL;