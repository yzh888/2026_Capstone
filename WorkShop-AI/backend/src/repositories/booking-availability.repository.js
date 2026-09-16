const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

// Serialises concurrent bookings for one provider inside a transaction. Two
// customers booking the same slot at the same time both pass the conflict
// query unless one of them waits for the other's transaction to finish.
async function lockProvider(providerId, client) {
  await client.query('SELECT id FROM providers WHERE id = $1 FOR UPDATE', [providerId]);
}

async function countAvailabilityRows(providerId, client) {
  const result = await queryable(client).query(
    'SELECT COUNT(*)::INTEGER AS count FROM availability WHERE provider_id = $1 AND is_available = TRUE',
    [providerId],
  );
  return result.rows[0].count;
}

// True when one availability row fully covers [startsAt, endsAt]. The row's
// own timezone converts the UTC instants to the provider's local wall-clock
// time, which is what day_of_week / start_time / end_time are stored in.
// A window that spans midnight in local time is never covered by a single
// row, which is the intended reading of availability_time_window_check.
async function isWindowCovered(providerId, startsAt, endsAt, client) {
  const result = await queryable(client).query(
    `
      SELECT 1
      FROM availability a
      CROSS JOIN LATERAL (
        SELECT
          ($2::timestamptz AT TIME ZONE a.timezone) AS local_start,
          ($3::timestamptz AT TIME ZONE a.timezone) AS local_end
      ) AS t
      WHERE a.provider_id = $1
        AND a.is_available = TRUE
        AND t.local_start::date = t.local_end::date
        AND a.day_of_week = EXTRACT(DOW FROM t.local_start)
        AND (a.valid_from IS NULL OR a.valid_from <= t.local_start::date)
        AND (a.valid_until IS NULL OR a.valid_until >= t.local_start::date)
        AND a.start_time <= t.local_start::time
        AND a.end_time >= t.local_end::time
      LIMIT 1
    `,
    [providerId, startsAt, endsAt],
  );
  return result.rowCount > 0;
}

// Returns the id of an active booking that overlaps the window, or null.
// Half-open ranges ('[)') let one booking end exactly when the next starts.
async function findConflictingBooking(providerId, startsAt, endsAt, excludeBookingId, client) {
  const result = await queryable(client).query(
    `
      SELECT id
      FROM bookings
      WHERE provider_id = $1
        AND status IN ('pending', 'confirmed', 'in_progress')
        AND tstzrange(starts_at, ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
        AND ($4::uuid IS NULL OR id <> $4::uuid)
      ORDER BY starts_at
      LIMIT 1
    `,
    [providerId, startsAt, endsAt, excludeBookingId ?? null],
  );
  return result.rows[0]?.id ?? null;
}

module.exports = {
  countAvailabilityRows,
  findConflictingBooking,
  isWindowCovered,
  lockProvider,
};
