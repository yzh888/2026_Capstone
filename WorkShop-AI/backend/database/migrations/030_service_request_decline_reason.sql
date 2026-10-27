ALTER TABLE service_requests
  ADD COLUMN provider_response_reason VARCHAR(30),
  ADD CONSTRAINT service_requests_provider_response_reason_check
    CHECK (
      provider_response_reason IS NULL
      OR (
        provider_response_status = 'declined'
        AND provider_response_reason IN (
          'unavailable_time',
          'service_area',
          'service_scope',
          'agreement',
          'other'
        )
      )
    );
