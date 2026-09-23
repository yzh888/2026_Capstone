CREATE TABLE customer_reference_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  service_request_id UUID NOT NULL,

  provider_id UUID NOT NULL,

  requester_customer_id UUID NOT NULL,

  reference_customer_id UUID NOT NULL,

  reference_booking_id UUID NOT NULL,

  request_message TEXT,

  response_text TEXT,

  status VARCHAR(20) NOT NULL DEFAULT 'pending',

  decision_at TIMESTAMPTZ,

  answered_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT reference_requests_service_request_fk
    FOREIGN KEY (service_request_id)
    REFERENCES service_requests (id)
    ON DELETE RESTRICT,

  CONSTRAINT reference_requests_provider_fk
    FOREIGN KEY (provider_id)
    REFERENCES providers (id)
    ON DELETE RESTRICT,

  CONSTRAINT reference_requests_requester_fk
    FOREIGN KEY (requester_customer_id)
    REFERENCES users (id)
    ON DELETE RESTRICT,

  CONSTRAINT reference_requests_reference_customer_fk
    FOREIGN KEY (reference_customer_id)
    REFERENCES users (id)
    ON DELETE RESTRICT,

  CONSTRAINT reference_requests_booking_fk
    FOREIGN KEY (reference_booking_id)
    REFERENCES bookings (id)
    ON DELETE RESTRICT,

  CONSTRAINT reference_requests_distinct_customers_check
    CHECK (requester_customer_id <> reference_customer_id),

  CONSTRAINT reference_requests_status_check
    CHECK (
      status IN (
        'pending',
        'accepted',
        'declined',
        'answered'
      )
    ),

  CONSTRAINT reference_requests_message_check
    CHECK (
      request_message IS NULL
      OR BTRIM(request_message) <> ''
    ),

  CONSTRAINT reference_requests_response_check
    CHECK (
      response_text IS NULL
      OR BTRIM(response_text) <> ''
    ),

  CONSTRAINT reference_requests_state_data_check
    CHECK (
      (
        status = 'pending'
        AND decision_at IS NULL
        AND response_text IS NULL
        AND answered_at IS NULL
      )
      OR
      (
        status = 'accepted'
        AND decision_at IS NOT NULL
        AND response_text IS NULL
        AND answered_at IS NULL
      )
      OR
      (
        status = 'declined'
        AND decision_at IS NOT NULL
        AND response_text IS NULL
        AND answered_at IS NULL
      )
      OR
      (
        status = 'answered'
        AND decision_at IS NOT NULL
        AND response_text IS NOT NULL
        AND answered_at IS NOT NULL
      )
    ),

  CONSTRAINT reference_requests_chronology_check
    CHECK (
      (decision_at IS NULL OR decision_at >= created_at)
      AND
      (
        answered_at IS NULL
        OR (
          decision_at IS NOT NULL
          AND answered_at >= decision_at
        )
      )
    ),

  CONSTRAINT reference_requests_request_customer_unique
    UNIQUE (service_request_id, reference_customer_id)
);

CREATE INDEX idx_reference_requests_requester_created
  ON customer_reference_requests (
    requester_customer_id,
    created_at DESC
  );

CREATE INDEX idx_reference_requests_recipient_status_created
  ON customer_reference_requests (
    reference_customer_id,
    status,
    created_at DESC
  );

CREATE INDEX idx_reference_requests_provider_created
  ON customer_reference_requests (
    provider_id,
    created_at DESC
  );

CREATE INDEX idx_reference_requests_booking
  ON customer_reference_requests (reference_booking_id);


CREATE OR REPLACE FUNCTION
validate_customer_reference_request_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  request_customer_id UUID;
  request_provider_id UUID;
  request_status VARCHAR(20);

  booking_customer_id UUID;
  booking_provider_id UUID;
  booking_status VARCHAR(20);
BEGIN
  SELECT
    customer_id,
    provider_id,
    status
  INTO
    request_customer_id,
    request_provider_id,
    request_status
  FROM service_requests
  WHERE id = NEW.service_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'Reference request service request does not exist'
      USING ERRCODE = '23514';
  END IF;

  IF request_customer_id <> NEW.requester_customer_id THEN
    RAISE EXCEPTION
      'Reference requester must own the service request'
      USING ERRCODE = '23514';
  END IF;

  IF request_provider_id IS NULL
     OR request_provider_id <> NEW.provider_id THEN
    RAISE EXCEPTION
      'Reference request provider must match the service request provider'
      USING ERRCODE = '23514';
  END IF;

  IF request_status NOT IN ('open', 'quoted') THEN
    RAISE EXCEPTION
      'References may only be requested for open or quoted service requests'
      USING ERRCODE = '23514';
  END IF;

  SELECT
    customer_id,
    provider_id,
    status
  INTO
    booking_customer_id,
    booking_provider_id,
    booking_status
  FROM bookings
  WHERE id = NEW.reference_booking_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'Reference booking does not exist'
      USING ERRCODE = '23514';
  END IF;

  IF booking_customer_id <> NEW.reference_customer_id THEN
    RAISE EXCEPTION
      'Reference customer must match the reference booking customer'
      USING ERRCODE = '23514';
  END IF;

  IF booking_provider_id <> NEW.provider_id THEN
    RAISE EXCEPTION
      'Reference booking provider must match the requested provider'
      USING ERRCODE = '23514';
  END IF;

  IF booking_status <> 'completed' THEN
    RAISE EXCEPTION
      'Only customers with completed bookings may provide references'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER reference_requests_validate_consistency
BEFORE INSERT OR UPDATE OF
  service_request_id,
  provider_id,
  requester_customer_id,
  reference_customer_id,
  reference_booking_id
ON customer_reference_requests
FOR EACH ROW
EXECUTE FUNCTION validate_customer_reference_request_consistency();

CREATE OR REPLACE FUNCTION
validate_customer_reference_request_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = NEW.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'pending'
     AND NEW.status IN ('accepted', 'declined') THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'accepted'
     AND NEW.status = 'answered' THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION
    'Invalid customer reference request status transition: % to %',
    OLD.status,
    NEW.status
    USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER reference_requests_validate_transition
BEFORE UPDATE OF status
ON customer_reference_requests
FOR EACH ROW
EXECUTE FUNCTION validate_customer_reference_request_transition();


CREATE TRIGGER customer_reference_requests_set_updated_at
BEFORE UPDATE
ON customer_reference_requests
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
