const financialRepository = require('../repositories/admin-financial.repository');
const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;
const PAYMENT_STATUSES = [
  'pending',
  'authorized',
  'succeeded',
  'failed',
  'refunded',
  'cancelled',
];

async function requireCurrentAdmin(adminUserId) {
  const admin = await userRepository.findAuthStateById(adminUserId);

  if (
    !admin
    || admin.accountStatus !== 'active'
    || !admin.roles.includes('admin')
  ) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'An active administrator account is required.',
    );
  }
}

function paymentPeriod(days, now = new Date()) {
  const todayStart = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const endAt = new Date(todayStart + DAY_MILLISECONDS);
  const startAt = new Date(endAt.getTime() - days * DAY_MILLISECONDS);

  return {
    startAt,
    endAt,
    period: {
      days,
      startAt: startAt.toISOString(),
      endAtExclusive: endAt.toISOString(),
    },
  };
}

async function getSummary(adminUserId, { days, currency }, now) {
  await requireCurrentAdmin(adminUserId);
  const { startAt, endAt, period } = paymentPeriod(days, now);
  const rows = await financialRepository.getPaymentSummaryByStatus({
    currency,
    startAt,
    endAt,
  });
  const statusCounts = Object.fromEntries(
    PAYMENT_STATUSES.map((status) => [status, 0]),
  );
  let succeededAmountMinor = '0';

  for (const row of rows) {
    statusCounts[row.status] = row.count;
    if (row.status === 'succeeded') {
      succeededAmountMinor = row.succeeded_amount_minor;
    }
  }

  return {
    currency,
    period,
    succeededAmountMinor,
    succeededCount: statusCounts.succeeded,
    statusCounts,
  };
}

async function getTrend(adminUserId, { days, currency }, now) {
  await requireCurrentAdmin(adminUserId);
  const { startAt, endAt, period } = paymentPeriod(days, now);
  const rows = await financialRepository.getSucceededDailyAmounts({
    currency,
    startAt,
    endAt,
  });
  const amountsByDate = new Map(
    rows.map((row) => [row.date, row.succeeded_amount_minor]),
  );
  const trend = [];

  for (let day = 0; day < days; day += 1) {
    const date = new Date(startAt.getTime() + day * DAY_MILLISECONDS)
      .toISOString()
      .slice(0, 10);
    trend.push({
      date,
      succeededAmountMinor: amountsByDate.get(date) ?? '0',
    });
  }

  return { currency, period, trend };
}

module.exports = { getSummary, getTrend };
