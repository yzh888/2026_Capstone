function createAvailabilityRepository() {
  return {
    async schedules(providerId, client) {
      return (await client.query('SELECT id,day_of_week,start_time::text,end_time::text,timezone,valid_from::text,valid_until::text,is_available,updated_at FROM availability WHERE provider_id=$1 ORDER BY id LIMIT 65', [providerId])).rows;
    },
    async busy(providerId, startsAt, endsAt, client) {
      // Times only: no identities leave this aggregate capacity query.
      return (await client.query("SELECT starts_at,ends_at FROM bookings WHERE provider_id=$1 AND status IN ('pending','confirmed','in_progress') AND starts_at<$3::timestamptz AND ends_at>$2::timestamptz ORDER BY starts_at,ends_at LIMIT 257", [providerId, startsAt, endsAt])).rows;
    },
  };
}
module.exports = { createAvailabilityRepository };
