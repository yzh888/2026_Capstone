-- Prospective only. No backfill and no historical dates inferred from updated_at.
CREATE TABLE pricing_observation_coverage (
  kind TEXT PRIMARY KEY CHECK (kind IN ('declarations','submitted_requests')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO pricing_observation_coverage(kind) VALUES ('declarations'),('submitted_requests');

CREATE TABLE pricing_declaration_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_id UUID REFERENCES services(id) ON DELETE CASCADE,
  quote_id UUID REFERENCES quotes(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN ('confirmed','reviewed','invalidated')),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  snapshot JSONB,
  CHECK ((service_id IS NULL) <> (quote_id IS NULL)),
  CHECK ((event_kind='invalidated' AND snapshot IS NULL) OR
    (event_kind<>'invalidated' AND snapshot IS NOT NULL AND jsonb_typeof(snapshot)='object'))
);
CREATE INDEX pricing_declaration_events_service_time ON pricing_declaration_events(service_id,recorded_at,id);

CREATE FUNCTION capture_pricing_declaration_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE provider UUID; areas JSONB;
BEGIN
  IF NEW.service_id IS NOT NULL THEN
    SELECT provider_id INTO STRICT provider FROM services WHERE id=NEW.service_id;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('latitude',l.latitude::text,'longitude',l.longitude::text,
      'radius_km',a.radius_km::text) ORDER BY a.id),'[]'::jsonb) INTO areas
      FROM provider_service_areas a JOIN locations l ON l.id=a.location_id
      WHERE a.provider_id=provider AND l.visibility='public' AND l.owner_user_id IS NULL;
  ELSE
    SELECT provider_id INTO STRICT provider FROM quotes WHERE id=NEW.quote_id;
    areas := '[]'::jsonb;
  END IF;
  INSERT INTO pricing_declaration_events(service_id,quote_id,provider_id,category_id,event_kind,snapshot)
  VALUES(NEW.service_id,NEW.quote_id,provider,NEW.category_id,
    CASE WHEN TG_OP='INSERT' OR NEW.id<>OLD.id THEN 'confirmed' ELSE 'reviewed' END,
    jsonb_build_object('declaration_id',NEW.id,'source_revision',NEW.source_revision,'amount_minor',NEW.amount_minor::text,
      'currency',NEW.currency,'details',NEW.details,'confirmed_by',NEW.confirmed_by,
      'confirmed_at',to_char(NEW.confirmed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'review_status',NEW.review_status,'reviewed_by',NEW.reviewed_by,
      'reviewed_at',to_char(NEW.reviewed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'areas',areas));
  RETURN NEW;
END $$;
CREATE TRIGGER pricing_declaration_event AFTER INSERT OR UPDATE ON pricing_declarations
  FOR EACH ROW EXECUTE FUNCTION capture_pricing_declaration_event();

CREATE FUNCTION invalidate_pricing_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
    INSERT INTO pricing_declaration_events(service_id,quote_id,provider_id,category_id,event_kind)
    SELECT CASE WHEN TG_TABLE_NAME='services' THEN OLD.id ELSE NULL END,
      CASE WHEN TG_TABLE_NAME='quotes' THEN OLD.id ELSE NULL END,OLD.provider_id,d.category_id,'invalidated'
      FROM pricing_declarations d WHERE
        (TG_TABLE_NAME='services' AND d.service_id=OLD.id) OR (TG_TABLE_NAME='quotes' AND d.quote_id=OLD.id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pricing_service_history_invalidation AFTER UPDATE ON services
  FOR EACH ROW EXECUTE FUNCTION invalidate_pricing_history();
CREATE TRIGGER pricing_quote_history_invalidation AFTER UPDATE ON quotes
  FOR EACH ROW EXECUTE FUNCTION invalidate_pricing_history();

-- Business signal: first submission, including later cancellations. Not searches/drafts.
CREATE TABLE pricing_demand_events (
  request_id UUID PRIMARY KEY REFERENCES service_requests(id) ON DELETE CASCADE,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  country_code CHAR(2) NOT NULL, city TEXT NOT NULL, district TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX pricing_demand_events_cohort_time ON pricing_demand_events(category_id,country_code,city,district,submitted_at);
CREATE FUNCTION capture_pricing_demand() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (TG_OP='INSERT' AND NEW.status='open')
    OR (TG_OP='UPDATE' AND OLD.status='draft' AND NEW.status='open') THEN
    INSERT INTO pricing_demand_events(request_id,category_id,country_code,city,district)
      SELECT NEW.id,NEW.category_id,l.country_code,l.city,l.district FROM locations l WHERE l.id=NEW.location_id
      ON CONFLICT(request_id) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pricing_request_submission AFTER INSERT OR UPDATE ON service_requests
  FOR EACH ROW EXECUTE FUNCTION capture_pricing_demand();

-- Ordinary writes cannot rewrite event history. Source deletion cascades remove
-- dependent data; no global retention period or analytics endpoint is invented.
CREATE FUNCTION immutable_pricing_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND pg_trigger_depth()>1 THEN
    UPDATE pricing_observation_coverage SET started_at=clock_timestamp()
      WHERE kind=CASE WHEN TG_TABLE_NAME='pricing_demand_events' THEN 'submitted_requests' ELSE 'declarations' END;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' AND pg_trigger_depth()>1 AND NEW.category_id IS NULL
    AND (to_jsonb(NEW)-'category_id')=(to_jsonb(OLD)-'category_id') THEN
    UPDATE pricing_observation_coverage SET started_at=clock_timestamp()
      WHERE kind=CASE WHEN TG_TABLE_NAME='pricing_demand_events' THEN 'submitted_requests' ELSE 'declarations' END;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Pricing observation events are append-only';
END $$;
CREATE TRIGGER immutable_pricing_declaration_event BEFORE UPDATE OR DELETE ON pricing_declaration_events
  FOR EACH ROW EXECUTE FUNCTION immutable_pricing_event();
CREATE TRIGGER immutable_pricing_demand_event BEFORE UPDATE OR DELETE ON pricing_demand_events
  FOR EACH ROW EXECUTE FUNCTION immutable_pricing_event();


-- Dormant registry. No authority, approved version, participant or installation
-- is provisioned here. A schema migration is never product approval.
CREATE TABLE pricing_registry_installation (
 singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK(singleton),
 instance_id UUID NOT NULL UNIQUE,
 origin TEXT NOT NULL CHECK(origin IN ('genuine_marketplace','synthetic_fixture'))
);
CREATE TABLE pricing_approval_authorities (
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 purpose TEXT NOT NULL CHECK(purpose IN ('policy','dataset','pilot','deployment','admission')),
 revoked_at TIMESTAMPTZ,
 PRIMARY KEY(user_id,purpose)
);
CREATE TABLE pricing_registry_versions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 configuration JSONB NOT NULL CHECK(jsonb_typeof(configuration)='object'),
 analytics_policy JSONB CHECK(jsonb_typeof(analytics_policy)='object'),
 content_digest TEXT NOT NULL CHECK(content_digest ~ '^[a-f0-9]{64}$'),
 created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 revoked_at TIMESTAMPTZ
);
CREATE TABLE pricing_registry_approvals (
 version_id UUID NOT NULL REFERENCES pricing_registry_versions(id) ON DELETE RESTRICT,
 purpose TEXT NOT NULL CHECK(purpose IN ('policy','dataset','pilot')),
 approved_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 reference TEXT NOT NULL CHECK(length(reference) BETWEEN 1 AND 160),
 approved_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 revoked_at TIMESTAMPTZ,
 PRIMARY KEY(version_id,purpose)
);
CREATE TABLE pricing_registry_deployment (
 singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK(singleton),
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 version_id UUID REFERENCES pricing_registry_versions(id) ON DELETE RESTRICT,
 revision UUID NOT NULL DEFAULT gen_random_uuid(),
 changed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
 CHECK(NOT enabled OR version_id IS NOT NULL)
);
INSERT INTO pricing_registry_deployment(singleton) VALUES(TRUE);
CREATE TABLE pricing_pilot_admissions (
 user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 version_id UUID NOT NULL REFERENCES pricing_registry_versions(id) ON DELETE RESTRICT,
 grant_id UUID NOT NULL DEFAULT gen_random_uuid(),
 admitted_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 expires_at TIMESTAMPTZ NOT NULL,
 revoked_at TIMESTAMPTZ
);
CREATE FUNCTION protect_pricing_registry_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
  AND (to_jsonb(NEW)-'revoked_at')=(to_jsonb(OLD)-'revoked_at') THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Pricing registry versions and approvals are immutable except one-way revocation';
END $$;
CREATE TRIGGER immutable_pricing_registry_version BEFORE UPDATE OR DELETE ON pricing_registry_versions
 FOR EACH ROW EXECUTE FUNCTION protect_pricing_registry_version();
CREATE TRIGGER immutable_pricing_registry_approval BEFORE UPDATE OR DELETE ON pricing_registry_approvals
 FOR EACH ROW EXECUTE FUNCTION protect_pricing_registry_version();

-- Availability time is separate from business submission time. Existing events
-- have unknown ingestion time; do not backfill historical availability.
ALTER TABLE pricing_demand_events ADD COLUMN recorded_at TIMESTAMPTZ;
ALTER TABLE pricing_demand_events ALTER COLUMN recorded_at SET DEFAULT clock_timestamp();
UPDATE pricing_observation_coverage SET started_at=clock_timestamp() WHERE kind='submitted_requests';
