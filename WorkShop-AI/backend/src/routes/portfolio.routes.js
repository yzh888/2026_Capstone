const express = require('express');
const portfolioController = require('../controllers/portfolio.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { uploadTo } = require('../middleware/upload');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  createPortfolioItemBodySchema,
  listPortfolioQuerySchema,
  portfolioItemParamsSchema,
  portfolioProviderParamsSchema,
} = require('../validators/portfolio.validators');

const portfolioRouter = express.Router();

// Public: anyone browsing a provider profile can see the portfolio.
portfolioRouter.get(
  '/:id/portfolio',
  validateRequest({ params: portfolioProviderParamsSchema, query: listPortfolioQuerySchema }),
  asyncHandler(portfolioController.listPortfolio),
);

// uploadTo must run before validateRequest: multer parses multipart/form-data
// and populates request.body, which the schema then validates.
portfolioRouter.post(
  '/:id/portfolio',
  authenticate,
  requireRole('provider', 'admin'),
  uploadTo('portfolio'),
  validateRequest({ params: portfolioProviderParamsSchema, body: createPortfolioItemBodySchema }),
  asyncHandler(portfolioController.createPortfolioItem),
);

portfolioRouter.delete(
  '/:id/portfolio/:itemId',
  authenticate,
  requireRole('provider', 'admin'),
  validateRequest({ params: portfolioItemParamsSchema }),
  asyncHandler(portfolioController.deletePortfolioItem),
);

module.exports = { portfolioRouter };
