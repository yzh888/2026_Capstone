ALTER TABLE quotes
  ADD COLUMN time_window_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN outside_availability_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD CONSTRAINT quotes_confirmed_window_check CHECK (
    NOT time_window_confirmed
    OR (proposed_start_at IS NOT NULL AND proposed_end_at IS NOT NULL
        AND proposed_end_at > proposed_start_at)
  ),
  ADD CONSTRAINT quotes_availability_confirmation_check CHECK (
    NOT outside_availability_confirmed OR time_window_confirmed
  );
