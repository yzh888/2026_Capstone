const analyticsRepository = require('../repositories/admin-analytics.repository');
const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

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

function bookingPeriod(days, now = new Date()) {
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

async function getOverview(adminUserId, { days }, now) {
  await requireCurrentAdmin(adminUserId);
  const { startAt, endAt, period } = bookingPeriod(days, now);
  const counts = await analyticsRepository.getOverviewCounts({ startAt, endAt });

  return { period, ...counts };
}

async function getBookingTrend(adminUserId, { days }, now) {
  await requireCurrentAdmin(adminUserId);
  const { startAt, endAt, period } = bookingPeriod(days, now);
  const dailyCounts = await analyticsRepository.getBookingDailyCounts({
    startAt,
    endAt,
  });
  const countsByDate = new Map(dailyCounts.map(({ date, count }) => [date, count]));
  const trend = [];

  for (let day = 0; day < days; day += 1) {
    const date = new Date(startAt.getTime() + day * DAY_MILLISECONDS)
      .toISOString()
      .slice(0, 10);
    trend.push({ date, count: countsByDate.get(date) ?? 0 });
  }

  return { period, trend };
}

module.exports = { getBookingTrend, getOverview };
