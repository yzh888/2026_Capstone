-- Foreign-key and common query-path indexes not already supplied by PK/UNIQUE constraints.
CREATE INDEX idx_user_roles_role ON user_roles (role_id);
CREATE INDEX idx_users_account_status ON users (account_status);
CREATE INDEX idx_refresh_tokens_active_account
  ON refresh_tokens (auth_account_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE INDEX idx_providers_verification_rating
  ON providers (verification_status, rating_average DESC);
CREATE INDEX idx_categories_parent ON categories (parent_id);
CREATE INDEX idx_categories_active_name ON categories (name) WHERE is_active = TRUE;
CREATE INDEX idx_locations_city_district ON locations (country_code, city, district);
CREATE INDEX idx_provider_service_areas_location ON provider_service_areas (location_id);
CREATE INDEX idx_services_provider_status ON services (provider_id, status);
CREATE INDEX idx_services_category_status ON services (category_id, status);
CREATE INDEX idx_services_skills_gin ON services USING GIN (skills);
CREATE INDEX idx_availability_provider_schedule
  ON availability (provider_id, day_of_week, start_time, end_time)
  WHERE is_available = TRUE;

CREATE INDEX idx_service_requests_customer_created
  ON service_requests (customer_id, created_at DESC);
CREATE INDEX idx_service_requests_discovery
  ON service_requests (category_id, location_id, status, created_at DESC);
CREATE INDEX idx_service_requests_location_status
  ON service_requests (location_id, status, created_at DESC);
CREATE INDEX idx_service_requests_open
  ON service_requests (created_at DESC)
  WHERE status IN ('open', 'matched', 'quoted');
CREATE INDEX idx_quotes_request_status ON quotes (service_request_id, status);
CREATE INDEX idx_quotes_provider_status ON quotes (provider_id, status, created_at DESC);
CREATE INDEX idx_quotes_service ON quotes (service_id) WHERE service_id IS NOT NULL;
CREATE INDEX idx_bookings_customer_schedule ON bookings (customer_id, starts_at DESC);
CREATE INDEX idx_bookings_provider_schedule ON bookings (provider_id, starts_at DESC);
CREATE INDEX idx_bookings_service ON bookings (service_id) WHERE service_id IS NOT NULL;
CREATE INDEX idx_bookings_location ON bookings (location_id);
CREATE INDEX idx_bookings_status_schedule ON bookings (status, starts_at);

CREATE INDEX idx_conversations_customer_updated ON conversations (customer_id, updated_at DESC);
CREATE INDEX idx_conversations_provider_updated ON conversations (provider_id, updated_at DESC);
CREATE INDEX idx_conversations_request
  ON conversations (service_request_id)
  WHERE service_request_id IS NOT NULL;
CREATE INDEX idx_conversations_booking
  ON conversations (booking_id)
  WHERE booking_id IS NOT NULL;
CREATE INDEX idx_messages_conversation_sent ON messages (conversation_id, sent_at DESC);
CREATE INDEX idx_messages_sender ON messages (sender_id);
CREATE INDEX idx_reviews_provider_created ON reviews (provider_id, created_at DESC);
CREATE INDEX idx_reviews_customer_created ON reviews (customer_id, created_at DESC);
CREATE INDEX idx_payments_booking_created ON payments (booking_id, created_at DESC);
CREATE INDEX idx_payments_payer_created ON payments (payer_id, created_at DESC);
CREATE INDEX idx_payments_status_created ON payments (status, created_at DESC);
CREATE INDEX idx_notifications_unread_user
  ON notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;
CREATE INDEX idx_notifications_user_created
  ON notifications (user_id, created_at DESC);
CREATE INDEX idx_favorites_provider ON favorites (provider_id, created_at DESC);

CREATE INDEX idx_user_interactions_user_created
  ON user_interactions (user_id, created_at DESC);
CREATE INDEX idx_user_interactions_type_created
  ON user_interactions (interaction_type, created_at DESC);
CREATE INDEX idx_user_interactions_provider_created
  ON user_interactions (provider_id, created_at DESC)
  WHERE provider_id IS NOT NULL;
CREATE INDEX idx_user_interactions_service_created
  ON user_interactions (service_id, created_at DESC)
  WHERE service_id IS NOT NULL;
CREATE INDEX idx_user_interactions_category_created
  ON user_interactions (category_id, created_at DESC)
  WHERE category_id IS NOT NULL;
CREATE INDEX idx_user_interactions_request_created
  ON user_interactions (request_id, created_at DESC)
  WHERE request_id IS NOT NULL;
CREATE INDEX idx_recommendation_logs_user_created
  ON recommendation_logs (user_id, created_at DESC);
CREATE INDEX idx_recommendation_logs_request_rank
  ON recommendation_logs (request_id, model_version, rank)
  WHERE request_id IS NOT NULL;
CREATE INDEX idx_recommendation_logs_provider_created
  ON recommendation_logs (provider_id, created_at DESC)
  WHERE provider_id IS NOT NULL;
CREATE INDEX idx_recommendation_logs_service_created
  ON recommendation_logs (service_id, created_at DESC)
  WHERE service_id IS NOT NULL;

-- Keep updated_at reliable without relying on every future repository to remember it.
CREATE TRIGGER users_set_updated_at
BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER auth_accounts_set_updated_at
BEFORE UPDATE ON auth_accounts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER providers_set_updated_at
BEFORE UPDATE ON providers
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER categories_set_updated_at
BEFORE UPDATE ON categories
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER locations_set_updated_at
BEFORE UPDATE ON locations
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER services_set_updated_at
BEFORE UPDATE ON services
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER availability_set_updated_at
BEFORE UPDATE ON availability
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER service_requests_set_updated_at
BEFORE UPDATE ON service_requests
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER quotes_set_updated_at
BEFORE UPDATE ON quotes
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER bookings_set_updated_at
BEFORE UPDATE ON bookings
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER conversations_set_updated_at
BEFORE UPDATE ON conversations
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER reviews_set_updated_at
BEFORE UPDATE ON reviews
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER payments_set_updated_at
BEFORE UPDATE ON payments
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Cross-table invariants that cannot be expressed with ordinary CHECK constraints.
CREATE OR REPLACE FUNCTION validate_booking_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  request_customer_id UUID;
  quote_request_id UUID;
  quote_provider_id UUID;
  quote_service_id UUID;
  quote_amount_minor BIGINT;
  quote_currency CHAR(3);
  quote_status VARCHAR(20);
  service_provider_id UUID;
BEGIN
  SELECT customer_id
  INTO request_customer_id
  FROM service_requests
  WHERE id = NEW.service_request_id;

  IF NOT FOUND OR request_customer_id <> NEW.customer_id THEN
    RAISE EXCEPTION 'Booking customer must match the service request customer'
      USING ERRCODE = '23514';
  END IF;

  SELECT service_request_id, provider_id, service_id, amount_minor, currency, status
  INTO quote_request_id, quote_provider_id, quote_service_id, quote_amount_minor, quote_currency, quote_status
  FROM quotes
  WHERE id = NEW.quote_id;

  IF NOT FOUND
     OR quote_request_id <> NEW.service_request_id
     OR quote_provider_id <> NEW.provider_id THEN
    RAISE EXCEPTION 'Booking request/provider must match the accepted quote'
      USING ERRCODE = '23514';
  END IF;

  IF quote_status <> 'accepted' THEN
    RAISE EXCEPTION 'A booking requires an accepted quote'
      USING ERRCODE = '23514';
  END IF;

  IF quote_service_id IS NOT NULL AND NEW.service_id IS DISTINCT FROM quote_service_id THEN
    RAISE EXCEPTION 'Booking service must match the quoted service'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.agreed_price_minor <> quote_amount_minor OR NEW.currency <> quote_currency THEN
    RAISE EXCEPTION 'Booking price and currency must match the accepted quote'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.service_id IS NOT NULL THEN
    SELECT provider_id
    INTO service_provider_id
    FROM services
    WHERE id = NEW.service_id;

    IF NOT FOUND OR service_provider_id <> NEW.provider_id THEN
      RAISE EXCEPTION 'Booking service must belong to the booking provider'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER bookings_validate_consistency
BEFORE INSERT OR UPDATE OF customer_id, provider_id, service_id, service_request_id, quote_id, agreed_price_minor, currency
ON bookings
FOR EACH ROW EXECUTE FUNCTION validate_booking_consistency();

CREATE OR REPLACE FUNCTION validate_review_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  booking_customer_id UUID;
  booking_provider_id UUID;
  booking_status VARCHAR(20);
BEGIN
  SELECT customer_id, provider_id, status
  INTO booking_customer_id, booking_provider_id, booking_status
  FROM bookings
  WHERE id = NEW.booking_id;

  IF NOT FOUND
     OR booking_customer_id <> NEW.customer_id
     OR booking_provider_id <> NEW.provider_id THEN
    RAISE EXCEPTION 'Review customer/provider must match the booking'
      USING ERRCODE = '23514';
  END IF;

  IF booking_status <> 'completed' THEN
    RAISE EXCEPTION 'Only completed bookings may be reviewed'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER reviews_validate_consistency
BEFORE INSERT OR UPDATE OF booking_id, customer_id, provider_id
ON reviews
FOR EACH ROW EXECUTE FUNCTION validate_review_consistency();

CREATE OR REPLACE FUNCTION validate_conversation_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  request_customer_id UUID;
  booking_customer_id UUID;
  booking_provider_id UUID;
  booking_request_id UUID;
BEGIN
  IF NEW.service_request_id IS NOT NULL THEN
    SELECT customer_id
    INTO request_customer_id
    FROM service_requests
    WHERE id = NEW.service_request_id;

    IF NOT FOUND OR request_customer_id <> NEW.customer_id THEN
      RAISE EXCEPTION 'Conversation request must belong to the conversation customer'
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
      RAISE EXCEPTION 'Conversation booking participants must match the booking'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.service_request_id IS NOT NULL AND booking_request_id <> NEW.service_request_id THEN
      RAISE EXCEPTION 'Conversation request must match the booking request'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER conversations_validate_consistency
BEFORE INSERT OR UPDATE OF customer_id, provider_id, service_request_id, booking_id
ON conversations
FOR EACH ROW EXECUTE FUNCTION validate_conversation_consistency();

CREATE OR REPLACE FUNCTION validate_message_sender()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  conversation_customer_id UUID;
  provider_user_id UUID;
BEGIN
  SELECT conversations.customer_id, providers.user_id
  INTO conversation_customer_id, provider_user_id
  FROM conversations
  JOIN providers ON providers.id = conversations.provider_id
  WHERE conversations.id = NEW.conversation_id;

  IF NOT FOUND OR NEW.sender_id NOT IN (conversation_customer_id, provider_user_id) THEN
    RAISE EXCEPTION 'Message sender must be a conversation participant'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER messages_validate_sender
BEFORE INSERT OR UPDATE OF conversation_id, sender_id
ON messages
FOR EACH ROW EXECUTE FUNCTION validate_message_sender();

CREATE OR REPLACE FUNCTION refresh_provider_rating_summary(target_provider_id UUID)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE providers
  SET
    rating_average = summary.average_rating,
    rating_count = summary.review_count,
    updated_at = NOW()
  FROM (
    SELECT
      COALESCE(ROUND(AVG(overall_rating)::NUMERIC, 2), 0) AS average_rating,
      COUNT(*)::INTEGER AS review_count
    FROM reviews
    WHERE provider_id = target_provider_id
  ) AS summary
  WHERE providers.id = target_provider_id;
END;
$$;

CREATE OR REPLACE FUNCTION update_provider_rating_summary()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM refresh_provider_rating_summary(OLD.provider_id);
  ELSIF TG_OP = 'UPDATE' AND OLD.provider_id IS DISTINCT FROM NEW.provider_id THEN
    PERFORM refresh_provider_rating_summary(OLD.provider_id);
    PERFORM refresh_provider_rating_summary(NEW.provider_id);
  ELSE
    PERFORM refresh_provider_rating_summary(NEW.provider_id);
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER reviews_update_provider_rating
AFTER INSERT OR UPDATE OR DELETE ON reviews
FOR EACH ROW EXECUTE FUNCTION update_provider_rating_summary();
