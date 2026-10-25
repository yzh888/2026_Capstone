const { getPool } = require('../config/database');

async function getPaymentSummaryByStatus({ currency, startAt, endAt }) {
  const result = await getPool().query(
    `
      SELECT
        status,
        COUNT(*)::INTEGER AS count,
        COALESCE(
          SUM(amount_minor) FILTER (WHERE status = 'succeeded'),
          0
        )::TEXT AS succeeded_amount_minor
      FROM payments
      WHERE currency = $1
        AND created_at >= $2
        AND created_at < $3
      GROUP BY status
    `,
    [currency, startAt, endAt],
  );

  return result.rows;
}

async function getSucceededDailyAmounts({ currency, startAt, endAt }) {
  const result = await getPool().query(
    `
      SELECT
        TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
        SUM(amount_minor)::TEXT AS succeeded_amount_minor
      FROM payments
      WHERE currency = $1
        AND status = 'succeeded'
        AND created_at >= $2
        AND created_at < $3
      GROUP BY 1
      ORDER BY 1
    `,
    [currency, startAt, endAt],
  );

  return result.rows;
}

module.exports = { getPaymentSummaryByStatus, getSucceededDailyAmounts };
