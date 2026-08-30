CREATE TABLE user_interactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID,
  interaction_type VARCHAR(40) NOT NULL,
  provider_id UUID,
  service_id UUID,
  category_id UUID,
  request_id UUID,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_interactions_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT user_interactions_provider_fk
    FOREIGN KEY (provider_id) REFERENCES providers (id) ON DELETE SET NULL,
  CONSTRAINT user_interactions_service_fk
    FOREIGN KEY (service_id) REFERENCES services (id) ON DELETE SET NULL,
  CONSTRAINT user_interactions_category_fk
    FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE SET NULL,
  CONSTRAINT user_interactions_request_fk
    FOREIGN KEY (request_id) REFERENCES service_requests (id) ON DELETE SET NULL,
  CONSTRAINT user_interactions_type_check
    CHECK (
      interaction_type IN (
        'search',
        'view_provider',
        'view_service',
        'favorite_provider',
        'request_quote',
        'accept_quote',
        'booking',
        'review'
      )
    ),
  CONSTRAINT user_interactions_metadata_object_check
    CHECK (metadata IS NULL OR JSONB_TYPEOF(metadata) = 'object')
);

CREATE TABLE recommendation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID,
  request_id UUID,
  provider_id UUID,
  service_id UUID,
  rank INTEGER NOT NULL,
  score NUMERIC(12, 6),
  model_version VARCHAR(100) NOT NULL,
  context JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT recommendation_logs_user_fk
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT recommendation_logs_request_fk
    FOREIGN KEY (request_id) REFERENCES service_requests (id) ON DELETE SET NULL,
  CONSTRAINT recommendation_logs_provider_fk
    FOREIGN KEY (provider_id) REFERENCES providers (id) ON DELETE SET NULL,
  CONSTRAINT recommendation_logs_service_fk
    FOREIGN KEY (service_id) REFERENCES services (id) ON DELETE SET NULL,
  CONSTRAINT recommendation_logs_rank_check
    CHECK (rank > 0),
  CONSTRAINT recommendation_logs_model_version_nonempty_check
    CHECK (BTRIM(model_version) <> ''),
  CONSTRAINT recommendation_logs_context_object_check
    CHECK (context IS NULL OR JSONB_TYPEOF(context) = 'object')
);
