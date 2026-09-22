DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM conversations
    WHERE service_request_id IS NOT NULL
    GROUP BY service_request_id, provider_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Duplicate request/provider conversations must be resolved before applying this migration';
  END IF;
END
$$;

CREATE UNIQUE INDEX conversations_request_provider_unique
  ON conversations (service_request_id, provider_id)
  WHERE service_request_id IS NOT NULL;

CREATE OR REPLACE FUNCTION validate_conversation_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  request_customer_id UUID;
  request_provider_id UUID;
  booking_customer_id UUID;
  booking_provider_id UUID;
  booking_request_id UUID;
BEGIN
  IF NEW.service_request_id IS NOT NULL THEN
    SELECT customer_id, provider_id
    INTO request_customer_id, request_provider_id
    FROM service_requests
    WHERE id = NEW.service_request_id;

    IF NOT FOUND
       OR request_customer_id <> NEW.customer_id
       OR (
         request_provider_id IS NOT NULL
         AND request_provider_id <> NEW.provider_id
       ) THEN
      RAISE EXCEPTION
        'Conversation participants must match the linked service request'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.booking_id IS NOT NULL THEN
    SELECT customer_id, provider_id, service_request_id
    INTO booking_customer_id, booking_provider_id, booking_request_id
    FROM bookings
    WHERE id = NEW.booking_id;

    IF NOT FOUND
       OR booking_customer_id <> NEW.customer_id
       OR booking_provider_id <> NEW.provider_id THEN
      RAISE EXCEPTION
        'Conversation booking participants must match the booking'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.service_request_id IS NOT NULL
       AND booking_request_id <> NEW.service_request_id THEN
      RAISE EXCEPTION
        'Conversation request must match the booking request'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;