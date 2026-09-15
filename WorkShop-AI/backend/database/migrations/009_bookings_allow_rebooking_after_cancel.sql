-- WorkShop AI
-- 009_bookings_allow_rebooking_after_cancel.sql
--
-- A service request and its accepted quote could only ever have ONE booking,
-- even after that booking was cancelled, which left the customer unable to
-- book again. Replace the two hard UNIQUE constraints with partial unique
-- indexes that only consider bookings which are still active.

ALTER TABLE bookings DROP CONSTRAINT bookings_request_unique;
ALTER TABLE bookings DROP CONSTRAINT bookings_quote_unique;

CREATE UNIQUE INDEX bookings_request_active_unique
  ON bookings (service_request_id)
  WHERE status <> 'cancelled';

CREATE UNIQUE INDEX bookings_quote_active_unique
  ON bookings (quote_id)
  WHERE status <> 'cancelled';
