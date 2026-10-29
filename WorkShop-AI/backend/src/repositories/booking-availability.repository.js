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

async function getProviderWindowAvailability(providerId, startsAt, endsAt, client) {
  // Split clock-change days into real minutes so repeated local times stay separate.
  const result = await queryable(client).query(
    `
      WITH published AS (
        SELECT day_of_week, start_time, end_time, timezone, valid_from, valid_until
        FROM availability
        WHERE provider_id = $1 AND is_available = TRUE
      ), local_days AS (
        SELECT a.timezone,
          d.local_day::date + a.start_time AS local_start,
          d.local_day::date + a.end_time AS local_end,
          d.local_day AT TIME ZONE a.timezone AS day_start,
          (d.local_day + INTERVAL '1 day') AT TIME ZONE a.timezone AS day_end
        FROM published a
        CROSS JOIN LATERAL generate_series(
          ($2::timestamptz AT TIME ZONE a.timezone)::date::timestamp,
          ($3::timestamptz AT TIME ZONE a.timezone)::date::timestamp,
          INTERVAL '1 day'
        ) AS d(local_day)
        WHERE a.day_of_week = EXTRACT(DOW FROM d.local_day)
          AND (a.valid_from IS NULL OR a.valid_from <= d.local_day::date)
          AND (a.valid_until IS NULL OR a.valid_until >= d.local_day::date)
      ), occurrences AS (
        SELECT timezone, local_start AT TIME ZONE timezone AS starts_at,
          local_end AT TIME ZONE timezone AS ends_at
        FROM local_days
        WHERE day_end - day_start = INTERVAL '24 hours'
        UNION ALL
        SELECT d.timezone,
          t.tick + GREATEST(d.local_start - wall.local_tick, INTERVAL '0') AS starts_at,
          t.tick + LEAST(d.local_end - wall.local_tick, INTERVAL '1 minute') AS ends_at
        FROM local_days d
        CROSS JOIN LATERAL generate_series(
          date_trunc('minute', GREATEST(d.day_start, $2::timestamptz)),
          LEAST(d.day_end, $3::timestamptz), INTERVAL '1 minute'
        ) AS t(tick)
        CROSS JOIN LATERAL (SELECT t.tick AT TIME ZONE d.timezone AS local_tick) AS wall
        WHERE d.day_end - d.day_start <> INTERVAL '24 hours'
          AND t.tick < d.day_end AND t.tick < $3::timestamptz
          AND d.local_start < wall.local_tick + INTERVAL '1 minute'
          AND d.local_end > wall.local_tick
      ), matching_windows AS (
        SELECT timezone, GREATEST(starts_at, $2::timestamptz) AS starts_at,
          LEAST(ends_at, $3::timestamptz) AS ends_at
        FROM occurrences
        WHERE starts_at < $3::timestamptz AND ends_at > $2::timestamptz AND starts_at < ends_at
      )
      SELECT (SELECT COUNT(*)::INTEGER FROM published) AS published_rows,
        ARRAY(SELECT DISTINCT timezone FROM published ORDER BY timezone) AS timezones,
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'startsAt', starts_at, 'endsAt', ends_at, 'timezone', timezone
        ) ORDER BY starts_at, ends_at, timezone) FROM matching_windows), '[]'::jsonb) AS windows
    `,
    [providerId, startsAt, endsAt],
  );
  const row = result.rows[0];
  const merged = [];
  const windows = row.windows.map(window => ({
    start: new Date(window.startsAt).getTime(), end: new Date(window.endsAt).getTime(), timezone: window.timezone,
  })).sort((a, b) => a.start - b.start || a.end - b.end);
  for (const window of windows) {
    const previous = merged.at(-1);
    if (previous && window.start <= previous.end) {
      previous.end = Math.max(previous.end, window.end);
      previous.timezones.add(window.timezone);
    } else {
      merged.push({ start: window.start, end: window.end, timezones: new Set([window.timezone]) });
    }
  }
  const full = merged.length === 1 && merged[0].start <= new Date(startsAt).getTime()
    && merged[0].end >= new Date(endsAt).getTime();
  return {
    status: row.published_rows === 0 ? 'unpublished' : full ? 'full' : merged.length ? 'partial' : 'none',
    publishedRows: row.published_rows,
    timezones: row.timezones,
    overlapWindows: merged.map(window => ({
      startsAt: new Date(window.start).toISOString(), endsAt: new Date(window.end).toISOString(),
      timezones: [...window.timezones].sort(),
    })),
  };
}

async function isWindowCovered(providerId, startsAt, endsAt, client) {
  return (await getProviderWindowAvailability(providerId, startsAt, endsAt, client)).status === 'full';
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
  getProviderWindowAvailability,
  isWindowCovered,
  lockProvider,
};
