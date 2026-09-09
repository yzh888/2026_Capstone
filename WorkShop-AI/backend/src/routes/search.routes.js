const express = require('express');
const searchController = require('../controllers/search.controller');
const { optionalAuthenticate } = require('../middleware/authenticate');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const { searchQuerySchema } = require('../validators/search.validators');

const searchRouter = express.Router();
searchRouter.get(
  '/',
  // Search stays public. optionalAuthenticate only attaches request.auth when a
  // token is supplied, so the search interaction can be attributed to a user.
  optionalAuthenticate,
  validateRequest({ query: searchQuerySchema }),
  asyncHandler(searchController.search),
);

module.exports = { searchRouter };
