const express = require('express');

const locationSuggestionController = require('../controllers/location-suggestion.controller');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const { suggestionQuerySchema } = require('../validators/location-suggestion.validators');

const locationSuggestionRouter = express.Router();

locationSuggestionRouter.get(
  '/',
  validateRequest({ query: suggestionQuerySchema }),
  asyncHandler(locationSuggestionController.listSuggestions)
);

module.exports = {
  locationSuggestionRouter
};