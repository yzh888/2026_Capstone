ALTER TABLE services
  ADD COLUMN admin_removed_at TIMESTAMPTZ,
  ADD COLUMN admin_removal_reason TEXT,
  ADD CONSTRAINT services_admin_removal_pair_check
    CHECK ((admin_removed_at IS NULL) = (admin_removal_reason IS NULL)),
  ADD CONSTRAINT services_admin_removal_reason_check
    CHECK (
      admin_removal_reason IS NULL
      OR (
        BTRIM(admin_removal_reason) <> ''
        AND CHAR_LENGTH(admin_removal_reason) <= 1000
      )
    ),
  ADD CONSTRAINT services_admin_removal_status_check
    CHECK (admin_removed_at IS NULL OR status = 'inactive');
