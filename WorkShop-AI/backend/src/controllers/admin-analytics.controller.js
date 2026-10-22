const adminAnalyticsService = require('../services/admin-analytics.service');

async function getAdminAnalyticsOverview(request, response) {
  const result = await adminAnalyticsService.getOverview(
    request.auth.userId,
    request.validated.query,
  );

  response.status(200).json(result);
}

async function getAdminBookingTrend(request, response) {
  const result = await adminAnalyticsService.getBookingTrend(
    request.auth.userId,
    request.validated.query,
  );

  response.status(200).json(result);
}

module.exports = { getAdminAnalyticsOverview, getAdminBookingTrend };
