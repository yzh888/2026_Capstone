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
const { z } = require('zod');
const { guideRequest } = require('../services/assistant-guidance.service');
const { previewRecommendations } = require('../services/semantic-preview.service');

const recommendationRouter = express.Router();

recommendationRouter.post(
  '/guide',
  validateRequest({
    body: z.object({
      text: z.string().trim().min(1).max(500),
    }).strict(),
  }),
  (request, response) => {
    response.status(200).json(
      guideRequest(request.validated.body.text),
    );
  },
);

recommendationRouter.post(
  '/preview',
  validateRequest({
    body: z.object({
      text: z.string().trim().min(1).max(500),
      k: z.number().int().min(1).max(20).default(10),
    }).strict(),
  }),
  asyncHandler(async (request, response) => {
    const { text, k } = request.validated.body;
    response.status(200).json(await previewRecommendations(text, k));
  }),
);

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
