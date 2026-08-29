CREATE TABLE service_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL,
  category_id UUID,
  location_id UUID NOT NULL,
  raw_query TEXT NOT NULL,
  description TEXT,
  budget_min_minor BIGINT,
  budget_max_minor BIGINT,
  currency CHAR(3) NOT NULL DEFAULT 'TRY',
  preferred_start_at TIMESTAMPTZ,
  preferred_end_at TIMESTAMPTZ,
  urgency VARCHAR(20) NOT NULL DEFAULT 'normal',
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT service_requests_customer_fk
    FOREIGN KEY (customer_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT service_requests_category_fk
    FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE SET NULL,
  CONSTRAINT service_requests_location_fk
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE RESTRICT,
  CONSTRAINT service_requests_raw_query_nonempty_check
    CHECK (BTRIM(raw_query) <> ''),
  CONSTRAINT service_requests_description_nonempty_check
    CHECK (description IS NULL OR BTRIM(description) <> ''),
  CONSTRAINT service_requests_budget_min_check
    CHECK (budget_min_minor IS NULL OR budget_min_minor >= 0),
  CONSTRAINT service_requests_budget_max_check
    CHECK (budget_max_minor IS NULL OR budget_max_minor >= 0),
  CONSTRAINT service_requests_budget_range_check
    CHECK (
      budget_min_minor IS NULL
      OR budget_max_minor IS NULL
      OR budget_max_minor >= budget_min_minor
    ),
  CONSTRAINT service_requests_currency_check
    CHECK (currency = UPPER(currency) AND currency ~ '^[A-Z]{3}$'),
  CONSTRAINT service_requests_preferred_window_check
    CHECK (
      preferred_end_at IS NULL
      OR preferred_start_at IS NULL
      OR preferred_end_at > preferred_start_at
    ),
  CONSTRAINT service_requests_urgency_check
    CHECK (urgency IN ('low', 'normal', 'high', 'emergency')),
  CONSTRAINT service_requests_status_check
    CHECK (status IN ('draft', 'open', 'matched', 'quoted', 'booked', 'cancelled', 'closed'))
);

CREATE TABLE quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_request_id UUID NOT NULL,
  provider_id UUID NOT NULL,
  service_id UUID,
  amount_minor BIGINT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'TRY',
  message TEXT,
  proposed_start_at TIMESTAMPTZ,
  proposed_end_at TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT quotes_request_provider_unique UNIQUE (service_request_id, provider_id),
  CONSTRAINT quotes_service_request_fk
    FOREIGN KEY (service_request_id) REFERENCES service_requests (id) ON DELETE RESTRICT,
  CONSTRAINT quotes_provider_fk
    FOREIGN KEY (provider_id) REFERENCES providers (id) ON DELETE RESTRICT,
  CONSTRAINT quotes_service_fk
    FOREIGN KEY (service_id) REFERENCES services (id) ON DELETE SET NULL,
  CONSTRAINT quotes_amount_check
    CHECK (amount_minor >= 0),
  CONSTRAINT quotes_currency_check
    CHECK (currency = UPPER(currency) AND currency ~ '^[A-Z]{3}$'),
  CONSTRAINT quotes_message_nonempty_check
    CHECK (message IS NULL OR BTRIM(message) <> ''),
  CONSTRAINT quotes_proposed_window_check
    CHECK (
      proposed_end_at IS NULL
      OR proposed_start_at IS NULL
      OR proposed_end_at > proposed_start_at
    ),
  CONSTRAINT quotes_expiry_check
    CHECK (expires_at IS NULL OR expires_at > created_at),
  CONSTRAINT quotes_status_check
    CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn', 'expired'))
);

CREATE TABLE bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL,
  provider_id UUID NOT NULL,
  service_id UUID,
  service_request_id UUID NOT NULL,
  quote_id UUID NOT NULL,
  location_id UUID NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  agreed_price_minor BIGINT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'TRY',
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT bookings_request_unique UNIQUE (service_request_id),
  CONSTRAINT bookings_quote_unique UNIQUE (quote_id),
  CONSTRAINT bookings_customer_fk
    FOREIGN KEY (customer_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT bookings_provider_fk
    FOREIGN KEY (provider_id) REFERENCES providers (id) ON DELETE RESTRICT,
  CONSTRAINT bookings_service_fk
    FOREIGN KEY (service_id) REFERENCES services (id) ON DELETE SET NULL,
  CONSTRAINT bookings_service_request_fk
    FOREIGN KEY (service_request_id) REFERENCES service_requests (id) ON DELETE RESTRICT,
  CONSTRAINT bookings_quote_fk
    FOREIGN KEY (quote_id) REFERENCES quotes (id) ON DELETE RESTRICT,
  CONSTRAINT bookings_location_fk
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE RESTRICT,
  CONSTRAINT bookings_time_window_check
    CHECK (ends_at > starts_at),
  CONSTRAINT bookings_price_check
    CHECK (agreed_price_minor >= 0),
  CONSTRAINT bookings_currency_check
    CHECK (currency = UPPER(currency) AND currency ~ '^[A-Z]{3}$'),
  CONSTRAINT bookings_status_check
    CHECK (status IN ('pending', 'confirmed', 'in_progress', 'completed', 'cancelled'))
);

