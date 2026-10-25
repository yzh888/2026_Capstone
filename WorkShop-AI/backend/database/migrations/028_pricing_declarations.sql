-- No backfill: legacy prices remain unknown. These are provider declarations,
-- not evidence that a job was paid or an independently observed market price.
CREATE TABLE pricing_declarations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID UNIQUE REFERENCES services(id) ON DELETE CASCADE,
  quote_id UUID UNIQUE REFERENCES quotes(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  source_revision TEXT NOT NULL,
  details JSONB NOT NULL CHECK (jsonb_typeof(details) = 'object'),
  confirmed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','verified','rejected')),
  reviewed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_at TIMESTAMPTZ,
  review_reference TEXT,
  CHECK ((service_id IS NULL) <> (quote_id IS NULL)),
  CHECK (octet_length(details::text) <= 6000),
  CHECK (source_revision ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$'),
  CHECK ((review_status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND review_reference IS NULL)
    OR (review_status <> 'pending' AND reviewed_by IS NOT NULL AND reviewed_by <> confirmed_by
      AND reviewed_at IS NOT NULL AND review_reference IS NOT NULL
      AND reviewed_at >= confirmed_at AND length(btrim(review_reference)) BETWEEN 1 AND 500))
);
