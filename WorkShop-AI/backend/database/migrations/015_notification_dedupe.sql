-- 015: notification de-duplication + unread index
-- dedupe_key: optional per-user idempotency key, e.g. "booking_reminder:<bookingId>:<startsAtISO>".
-- Inserting the same (user_id, dedupe_key) twice is a silent no-op (ON CONFLICT DO NOTHING).

ALTER TABLE notifications
  ADD COLUMN dedupe_key VARCHAR(160);

CREATE UNIQUE INDEX notifications_user_dedupe_unique
  ON notifications (user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX notifications_user_unread_idx
  ON notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;