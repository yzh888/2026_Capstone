-- 031: leading indexes for the Pricing foreign keys added in 028/029.
-- (030 is reserved by another team member.)
-- Every other foreign key in the schema has one (enforced by db:validate):
-- without them, deleting or updating a referenced user, category, quote,
-- provider or registry version scans the Pricing table under lock.
-- Additive only: no data change, safe on databases that already ran 028/029.

CREATE INDEX idx_pricing_declarations_category
  ON pricing_declarations (category_id);
CREATE INDEX idx_pricing_declarations_confirmed_by
  ON pricing_declarations (confirmed_by);
CREATE INDEX idx_pricing_declarations_reviewed_by
  ON pricing_declarations (reviewed_by)
  WHERE reviewed_by IS NOT NULL;

CREATE INDEX idx_pricing_declaration_events_quote
  ON pricing_declaration_events (quote_id, recorded_at, id)
  WHERE quote_id IS NOT NULL;
CREATE INDEX idx_pricing_declaration_events_provider
  ON pricing_declaration_events (provider_id, recorded_at, id);
CREATE INDEX idx_pricing_declaration_events_category
  ON pricing_declaration_events (category_id)
  WHERE category_id IS NOT NULL;

CREATE INDEX idx_pricing_registry_versions_created_by
  ON pricing_registry_versions (created_by);
CREATE INDEX idx_pricing_registry_approvals_approved_by
  ON pricing_registry_approvals (approved_by);
CREATE INDEX idx_pricing_registry_deployment_version
  ON pricing_registry_deployment (version_id);
CREATE INDEX idx_pricing_registry_deployment_changed_by
  ON pricing_registry_deployment (changed_by);
CREATE INDEX idx_pricing_pilot_admissions_version
  ON pricing_pilot_admissions (version_id);
CREATE INDEX idx_pricing_pilot_admissions_admitted_by
  ON pricing_pilot_admissions (admitted_by);
