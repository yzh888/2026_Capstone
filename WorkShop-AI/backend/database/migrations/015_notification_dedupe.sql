-- 015: notification de-duplication
-- dedupe_key: optional per-user idempotency key, e.g. "booking_reminder:<bookingId>:<startsAtISO>".
-- Inserting the same (user_id, dedupe_key) twice is a silent no-op (ON CONFLICT DO NOTHING).
-- Note: the unread-notifications index already exists as idx_notifications_unread_user (migration 007).

ALTER TABLE notifications
  ADD COLUMN dedupe_key VARCHAR(160);

CREATE UNIQUE INDEX notifications_user_dedupe_unique
  ON notifications (user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;