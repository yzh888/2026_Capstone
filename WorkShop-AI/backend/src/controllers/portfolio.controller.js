const portfolioService = require('../services/portfolio.service');

async function createPortfolioItem(request, response) {
  const item = await portfolioService.addPortfolioItem(
    request.validated.params.id,
    request.auth.userId,
    request.auth.roles,
    request.file,
    request.validated.body,
  );
  response.status(201).json({ item });
}

async function listPortfolio(request, response) {
  const result = await portfolioService.listPortfolio(
    request.validated.params.id,
    request.validated.query,
  );
  response.status(200).json(result);
}

async function deletePortfolioItem(request, response) {
  await portfolioService.removePortfolioItem(
    request.validated.params.id,
    request.validated.params.itemId,
    request.auth.userId,
    request.auth.roles,
  );
  response.status(204).send();
}

module.exports = { createPortfolioItem, deletePortfolioItem, listPortfolio };
