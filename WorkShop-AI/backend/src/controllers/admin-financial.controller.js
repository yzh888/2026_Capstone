const adminFinancialService = require('../services/admin-financial.service');

async function getAdminFinancialSummary(request, response) {
  const result = await adminFinancialService.getSummary(
    request.auth.userId,
    request.validated.query,
  );

  response.status(200).json(result);
}

async function getAdminFinancialTrend(request, response) {
  const result = await adminFinancialService.getTrend(
    request.auth.userId,
    request.validated.query,
  );

  response.status(200).json(result);
}

module.exports = { getAdminFinancialSummary, getAdminFinancialTrend };
