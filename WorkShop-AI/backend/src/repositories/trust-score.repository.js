const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

function mapProviderTrustScoreInputs(row) {
  if (!row) return null;

  const reviewCount = Number(row.rating_count);

  return {
    providerId: row.provider_id,
    averageRating:
      reviewCount === 0
        ? null
        : Number(row.rating_average),
    reviewCount,
    analyzableReviewCount: Number(
      row.analyzable_review_count,
    ),
    verificationStatus: row.verification_status,
    completedBookingCount: Number(
      row.completed_booking_count,
    ),
  };
}

async function getProviderTrustScoreInputs(
  providerId,
  client,
) {
  const result = await queryable(client).query(
    `
      SELECT
        p.id AS provider_id,
        p.verification_status,
        p.rating_average,
        p.rating_count,
        (
          SELECT COUNT(*)::INTEGER
          FROM reviews r
          WHERE r.provider_id = p.id
            AND r.review_text IS NOT NULL
        ) AS analyzable_review_count,
        (
          SELECT COUNT(*)::INTEGER
          FROM bookings b
          WHERE b.provider_id = p.id
            AND b.status = 'completed'
        ) AS completed_booking_count
      FROM providers p
      WHERE p.id = $1
    `,
    [providerId],
  );

  return mapProviderTrustScoreInputs(
    result.rows[0],
  );
}

async function getCompletedBookingCount(
  providerId,
  client,
) {
  const result = await queryable(client).query(
    `
      SELECT COUNT(*)::INTEGER AS completed_booking_count
      FROM bookings
      WHERE provider_id = $1
        AND status = 'completed'
    `,
    [providerId],
  );

  return Number(
    result.rows[0]?.completed_booking_count ?? 0,
  );
}

module.exports = {
  getCompletedBookingCount,
  getProviderTrustScoreInputs,
};