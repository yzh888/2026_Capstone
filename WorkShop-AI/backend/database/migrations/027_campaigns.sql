-- Week 11 Campaign Management V1: a Campaign promotes Categories or Services.
CREATE TABLE campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  target_type VARCHAR(10) NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT campaigns_id_target_type_unique UNIQUE (id, target_type),
  CONSTRAINT campaigns_creator_fk
    FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT campaigns_title_check
    CHECK (BTRIM(title) <> ''),
  CONSTRAINT campaigns_description_check
    CHECK (BTRIM(description) <> '' AND CHAR_LENGTH(description) <= 5000),
  CONSTRAINT campaigns_target_type_check
    CHECK (target_type IN ('category', 'service')),
  CONSTRAINT campaigns_time_window_check
    CHECK (ends_at > starts_at)
);

CREATE TABLE campaign_categories (
  campaign_id UUID NOT NULL,
  target_type VARCHAR(10) NOT NULL DEFAULT 'category',
  category_id UUID NOT NULL,

  CONSTRAINT campaign_categories_primary_key PRIMARY KEY (campaign_id, category_id),
  CONSTRAINT campaign_categories_type_check
    CHECK (target_type = 'category'),
  CONSTRAINT campaign_categories_campaign_fk
    FOREIGN KEY (campaign_id, target_type)
    REFERENCES campaigns (id, target_type) ON DELETE CASCADE,
  CONSTRAINT campaign_categories_category_fk
    FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE RESTRICT
);

CREATE TABLE campaign_services (
  campaign_id UUID NOT NULL,
  target_type VARCHAR(10) NOT NULL DEFAULT 'service',
  service_id UUID NOT NULL,

  CONSTRAINT campaign_services_primary_key PRIMARY KEY (campaign_id, service_id),
  CONSTRAINT campaign_services_type_check
    CHECK (target_type = 'service'),
  CONSTRAINT campaign_services_campaign_fk
    FOREIGN KEY (campaign_id, target_type)
    REFERENCES campaigns (id, target_type) ON DELETE CASCADE,
  CONSTRAINT campaign_services_service_fk
    FOREIGN KEY (service_id) REFERENCES services (id) ON DELETE RESTRICT
);

CREATE INDEX idx_campaigns_admin_created
  ON campaigns (created_at DESC, id DESC);
CREATE INDEX idx_campaigns_public_window
  ON campaigns (ends_at, starts_at DESC, id DESC)
  WHERE is_published = TRUE;
CREATE INDEX idx_campaigns_creator
  ON campaigns (created_by);
CREATE INDEX idx_campaign_categories_category
  ON campaign_categories (category_id);
CREATE INDEX idx_campaign_services_service
  ON campaign_services (service_id);

-- Target rows may be replaced within one transaction, so check the final set
-- at commit instead of rejecting the temporary gap between delete and insert.
CREATE OR REPLACE FUNCTION validate_campaign_has_target()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_campaign_id UUID;
  v_target_type VARCHAR(10);
BEGIN
  IF TG_TABLE_NAME = 'campaigns' THEN
    v_campaign_id := NEW.id;
  ELSE
    v_campaign_id := OLD.campaign_id;
  END IF;

  SELECT target_type INTO v_target_type
  FROM campaigns
  WHERE id = v_campaign_id;

  -- A deleted Campaign may cascade to its target rows.
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF (
    v_target_type = 'category'
    AND NOT EXISTS (
      SELECT 1 FROM campaign_categories WHERE campaign_id = v_campaign_id
    )
  ) OR (
    v_target_type = 'service'
    AND NOT EXISTS (
      SELECT 1 FROM campaign_services WHERE campaign_id = v_campaign_id
    )
  ) THEN
    RAISE EXCEPTION 'Campaign % must have at least one target', v_campaign_id
      USING ERRCODE = '23514', CONSTRAINT = 'campaigns_nonempty_targets_check';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER campaigns_require_target
AFTER INSERT OR UPDATE ON campaigns
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION validate_campaign_has_target();

CREATE CONSTRAINT TRIGGER campaign_categories_require_target
AFTER DELETE OR UPDATE ON campaign_categories
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION validate_campaign_has_target();

CREATE CONSTRAINT TRIGGER campaign_services_require_target
AFTER DELETE OR UPDATE ON campaign_services
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION validate_campaign_has_target();

CREATE TRIGGER campaigns_set_updated_at
BEFORE UPDATE ON campaigns
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
