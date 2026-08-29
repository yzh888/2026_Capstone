CREATE TABLE conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL,
  provider_id UUID NOT NULL,
  service_request_id UUID,
  booking_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT conversations_customer_fk
    FOREIGN KEY (customer_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT conversations_provider_fk
    FOREIGN KEY (provider_id) REFERENCES providers (id) ON DELETE RESTRICT,
  CONSTRAINT conversations_service_request_fk
    FOREIGN KEY (service_request_id) REFERENCES service_requests (id) ON DELETE SET NULL,
  CONSTRAINT conversations_booking_fk
    FOREIGN KEY (booking_id) REFERENCES bookings (id) ON DELETE SET NULL
);

CREATE TABLE messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL,
  sender_id UUID NOT NULL,
  body TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ,
  CONSTRAINT messages_conversation_fk
    FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT messages_sender_fk
    FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT messages_body_nonempty_check
    CHECK (BTRIM(body) <> ''),
  CONSTRAINT messages_read_time_check
    CHECK (read_at IS NULL OR read_at >= sent_at)
);

CREATE TABLE reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  provider_id UUID NOT NULL,
  overall_rating SMALLINT NOT NULL,
  review_text TEXT,
  service_quality_rating SMALLINT NOT NULL,
  communication_rating SMALLINT NOT NULL,
  price_satisfaction_rating SMALLINT NOT NULL,
  punctuality_rating SMALLINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT reviews_booking_unique UNIQUE (booking_id),
  CONSTRAINT reviews_booking_fk
    FOREIGN KEY (booking_id) REFERENCES bookings (id) ON DELETE RESTRICT,
  CONSTRAINT reviews_customer_fk
    FOREIGN KEY (customer_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT reviews_provider_fk
    FOREIGN KEY (provider_id) REFERENCES providers (id) ON DELETE RESTRICT,
  CONSTRAINT reviews_overall_rating_check CHECK (overall_rating BETWEEN 1 AND 5),
  CONSTRAINT reviews_service_quality_rating_check CHECK (service_quality_rating BETWEEN 1 AND 5),
  CONSTRAINT reviews_communication_rating_check CHECK (communication_rating BETWEEN 1 AND 5),
  CONSTRAINT reviews_price_satisfaction_rating_check CHECK (price_satisfaction_rating BETWEEN 1 AND 5),
  CONSTRAINT reviews_punctuality_rating_check CHECK (punctuality_rating BETWEEN 1 AND 5),
  CONSTRAINT reviews_text_nonempty_check
    CHECK (review_text IS NULL OR BTRIM(review_text) <> '')
);

CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL,
  payer_id UUID NOT NULL,
  processor VARCHAR(40) NOT NULL,
  external_payment_id VARCHAR(255),
  amount_minor BIGINT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'TRY',
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT payments_external_identity_unique UNIQUE (processor, external_payment_id),
  CONSTRAINT payments_booking_fk
    FOREIGN KEY (booking_id) REFERENCES bookings (id) ON DELETE RESTRICT,
  CONSTRAINT payments_payer_fk
    FOREIGN KEY (payer_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT payments_processor_nonempty_check
    CHECK (BTRIM(processor) <> ''),
  CONSTRAINT payments_external_id_nonempty_check
    CHECK (external_payment_id IS NULL OR BTRIM(external_payment_id) <> ''),
  CONSTRAINT payments_amount_check
    CHECK (amount_minor > 0),
  CONSTRAINT payments_currency_check
    CHECK (currency = UPPER(currency) AND currency ~ '^[A-Z]{3}$'),
  CONSTRAINT payments_status_check
    CHECK (status IN ('pending', 'authorized', 'succeeded', 'failed', 'refunded', 'cancelled')),
  CONSTRAINT payments_paid_at_check
    CHECK (paid_at IS NULL OR paid_at >= created_at)
);

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  type VARCHAR(60) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  metadata JSONB,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notifications_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT notifications_type_nonempty_check
    CHECK (BTRIM(type) <> ''),
  CONSTRAINT notifications_title_nonempty_check
    CHECK (BTRIM(title) <> ''),
  CONSTRAINT notifications_body_nonempty_check
    CHECK (BTRIM(body) <> ''),
  CONSTRAINT notifications_metadata_object_check
    CHECK (metadata IS NULL OR JSONB_TYPEOF(metadata) = 'object'),
  CONSTRAINT notifications_read_time_check
    CHECK (read_at IS NULL OR read_at >= created_at)
);

CREATE TABLE favorites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL,
  provider_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT favorites_customer_provider_unique UNIQUE (customer_id, provider_id),
  CONSTRAINT favorites_customer_fk
    FOREIGN KEY (customer_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT favorites_provider_fk
    FOREIGN KEY (provider_id) REFERENCES providers (id) ON DELETE CASCADE
);

