const express = require('express');

const recommendationController = require(
  '../controllers/recommendation.controller'
);
const {
  optionalAuthenticate,
} = require('../middleware/authenticate');
const {
  validateRequest,
} = require('../middleware/validate-request');
const {
  asyncHandler,
} = require('../utils/async-handler');
const {
  recommendationBodySchema,
} = require('../validators/recommendation.validators');

const recommendationRouter = express.Router();

recommendationRouter.post(
  '/',
  optionalAuthenticate,
  validateRequest({
    body: recommendationBodySchema,
  }),
  asyncHandler(
    recommendationController.recommend,
  ),
);

module.exports = {
  recommendationRouter,
};