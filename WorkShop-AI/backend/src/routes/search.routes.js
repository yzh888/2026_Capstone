const express = require('express');
const searchController = require('../controllers/search.controller');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const { searchQuerySchema } = require('../validators/search.validators');

const searchRouter = express.Router();
searchRouter.get(
  '/',
  validateRequest({ query: searchQuerySchema }),
  asyncHandler(searchController.search),
);

module.exports = { searchRouter };
