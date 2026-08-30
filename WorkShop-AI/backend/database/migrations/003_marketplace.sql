CREATE TABLE providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  business_name VARCHAR(160) NOT NULL,
  profile_description TEXT,
  experience_years SMALLINT NOT NULL DEFAULT 0,
  verification_status VARCHAR(20) NOT NULL DEFAULT 'unverified',
  rating_average NUMERIC(3, 2) NOT NULL DEFAULT 0,
  rating_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT providers_user_unique UNIQUE (user_id),
  CONSTRAINT providers_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT providers_business_name_nonempty_check
    CHECK (BTRIM(business_name) <> ''),
  CONSTRAINT providers_experience_years_check
    CHECK (experience_years BETWEEN 0 AND 100),
  CONSTRAINT providers_verification_status_check
    CHECK (verification_status IN ('unverified', 'pending', 'verified', 'rejected', 'suspended')),
  CONSTRAINT providers_rating_average_check
    CHECK (rating_average BETWEEN 0 AND 5),
  CONSTRAINT providers_rating_count_check
    CHECK (rating_count >= 0),
  CONSTRAINT providers_rating_summary_check
    CHECK (
      (rating_count = 0 AND rating_average = 0)
      OR (rating_count > 0 AND rating_average BETWEEN 1 AND 5)
    )
);

CREATE TABLE categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id UUID,
  name VARCHAR(100) NOT NULL,
  slug VARCHAR(120) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT categories_name_unique UNIQUE (name),
  CONSTRAINT categories_slug_unique UNIQUE (slug),
  CONSTRAINT categories_parent_fk
    FOREIGN KEY (parent_id) REFERENCES categories (id) ON DELETE RESTRICT,
  CONSTRAINT categories_not_self_parent_check
    CHECK (parent_id IS NULL OR parent_id <> id),
  CONSTRAINT categories_name_nonempty_check
    CHECK (BTRIM(name) <> ''),
  CONSTRAINT categories_slug_format_check
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

CREATE TABLE locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code CHAR(2) NOT NULL,
  city VARCHAR(120) NOT NULL,
  district VARCHAR(120),
  address TEXT,
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT locations_country_code_check
    CHECK (country_code = UPPER(country_code) AND country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT locations_city_nonempty_check
    CHECK (BTRIM(city) <> ''),
  CONSTRAINT locations_district_nonempty_check
    CHECK (district IS NULL OR BTRIM(district) <> ''),
  CONSTRAINT locations_address_nonempty_check
    CHECK (address IS NULL OR BTRIM(address) <> ''),
  CONSTRAINT locations_coordinates_pair_check
    CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CONSTRAINT locations_latitude_check
    CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  CONSTRAINT locations_longitude_check
    CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180)
);

CREATE TABLE provider_service_areas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL,
  location_id UUID NOT NULL,
  radius_km NUMERIC(7, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT provider_service_areas_pair_unique UNIQUE (provider_id, location_id),
  CONSTRAINT provider_service_areas_provider_fk
    FOREIGN KEY (provider_id) REFERENCES providers (id) ON DELETE CASCADE,
  CONSTRAINT provider_service_areas_location_fk
    FOREIGN KEY (location_id) REFERENCES locations (id) ON DELETE RESTRICT,
  CONSTRAINT provider_service_areas_radius_check
    CHECK (radius_km > 0)
);

CREATE TABLE services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL,
  category_id UUID NOT NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  price_minor BIGINT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'TRY',
  skills TEXT[] NOT NULL DEFAULT '{}',
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT services_provider_fk
    FOREIGN KEY (provider_id) REFERENCES providers (id) ON DELETE RESTRICT,
  CONSTRAINT services_category_fk
    FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE RESTRICT,
  CONSTRAINT services_title_nonempty_check
    CHECK (BTRIM(title) <> ''),
  CONSTRAINT services_description_nonempty_check
    CHECK (BTRIM(description) <> ''),
  CONSTRAINT services_price_check
    CHECK (price_minor >= 0),
  CONSTRAINT services_currency_check
    CHECK (currency = UPPER(currency) AND currency ~ '^[A-Z]{3}$'),
  CONSTRAINT services_skills_no_null_check
    CHECK (ARRAY_POSITION(skills, NULL) IS NULL),
  CONSTRAINT services_status_check
    CHECK (status IN ('draft', 'active', 'inactive', 'archived'))
);

CREATE TABLE availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL,
  day_of_week SMALLINT NOT NULL,
  start_time TIME WITHOUT TIME ZONE NOT NULL,
  end_time TIME WITHOUT TIME ZONE NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Europe/Istanbul',
  valid_from DATE,
  valid_until DATE,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT availability_provider_fk
    FOREIGN KEY (provider_id) REFERENCES providers (id) ON DELETE CASCADE,
  CONSTRAINT availability_day_check
    CHECK (day_of_week BETWEEN 0 AND 6),
  CONSTRAINT availability_time_window_check
    CHECK (end_time > start_time),
  CONSTRAINT availability_timezone_nonempty_check
    CHECK (BTRIM(timezone) <> ''),
  CONSTRAINT availability_validity_check
    CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from)
);
