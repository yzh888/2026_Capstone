INSERT INTO roles (code, name, description)
VALUES
  ('customer', 'Customer', 'Can request, book, and review marketplace services.'),
  ('provider', 'Provider', 'Can maintain a provider profile and offer services.'),
  ('admin', 'Administrator', 'Can administer the WorkShop AI marketplace.')
ON CONFLICT (code) DO UPDATE
SET
  name = EXCLUDED.name,
  description = EXCLUDED.description;

INSERT INTO categories (name, slug, is_active)
VALUES
  ('Cleaning', 'cleaning', TRUE),
  ('Electrician', 'electrician', TRUE),
  ('Plumbing', 'plumbing', TRUE),
  ('Locksmith', 'locksmith', TRUE),
  ('Air-conditioner Maintenance', 'air-conditioner-maintenance', TRUE),
  ('Home Appliance Repair', 'home-appliance-repair', TRUE)
-- Preserve administrator changes to existing categories on later seed runs.
ON CONFLICT DO NOTHING;

