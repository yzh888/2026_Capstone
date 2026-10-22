const { getPool } = require('../config/database');

async function getOverviewCounts({ startAt, endAt }) {
  const result = await getPool().query(
    `
      SELECT
        (
          SELECT COUNT(*)::INTEGER
          FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
          WHERE r.code = 'customer'
        ) AS total_customers,
        (SELECT COUNT(*)::INTEGER FROM providers) AS total_providers,
        (
          SELECT COUNT(*)::INTEGER
          FROM providers
          WHERE verification_status = 'verified'
        ) AS verified_providers,
        (
          SELECT COUNT(*)::INTEGER
          FROM bookings
          WHERE created_at >= $1 AND created_at < $2
        ) AS total_bookings,
        (
          SELECT COUNT(*)::INTEGER
          FROM provider_verification_submissions
          WHERE status = 'pending'
        ) AS pending_verifications,
        (
          SELECT COUNT(*)::INTEGER
          FROM feedback
          WHERE status IN ('pending', 'in_progress')
        ) AS unresolved_feedback
    `,
    [startAt, endAt],
  );

  const row = result.rows[0];
  return {
    totalCustomers: row.total_customers,
    totalProviders: row.total_providers,
    verifiedProviders: row.verified_providers,
    totalBookings: row.total_bookings,
    pendingVerifications: row.pending_verifications,
    unresolvedFeedback: row.unresolved_feedback,
  };
}

async function getBookingDailyCounts({ startAt, endAt }) {
  const result = await getPool().query(
    `
      SELECT
        TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
        COUNT(*)::INTEGER AS count
      FROM bookings
      WHERE created_at >= $1 AND created_at < $2
      GROUP BY 1
      ORDER BY 1
    `,
    [startAt, endAt],
  );

  return result.rows;
}

module.exports = { getBookingDailyCounts, getOverviewCounts };
