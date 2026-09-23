const express = require('express');
const referenceRequestController = require('../controllers/reference-request.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  createReferenceRequestBodySchema,
  createReferenceResponseBodySchema,
  referenceRequestListQuerySchema,
  referenceRequestParamsSchema,
  serviceRequestReferenceParamsSchema,
  updateReferenceDecisionBodySchema,
} = require('../validators/reference-request.validators');

const serviceRequestReferenceRouter = express.Router();

serviceRequestReferenceRouter.post(
  '/:requestId/reference-requests',
  authenticate,
  requireRole('customer'),
  validateRequest({
    params: serviceRequestReferenceParamsSchema,
    body: createReferenceRequestBodySchema,
  }),
  asyncHandler(
    referenceRequestController.createReferenceRequest,
  ),
);

const referenceRequestRouter = express.Router();

referenceRequestRouter.use(authenticate);

referenceRequestRouter.get(
  '/',
  requireRole('customer'),
  validateRequest({
    query: referenceRequestListQuerySchema,
  }),
  asyncHandler(
    referenceRequestController.listReferenceRequests,
  ),
);

referenceRequestRouter.get(
  '/:id',
  validateRequest({
    params: referenceRequestParamsSchema,
  }),
  asyncHandler(
    referenceRequestController.getReferenceRequest,
  ),
);

referenceRequestRouter.patch(
  '/:id/decision',
  requireRole('customer'),
  validateRequest({
    params: referenceRequestParamsSchema,
    body: updateReferenceDecisionBodySchema,
  }),
  asyncHandler(
    referenceRequestController.decideReferenceRequest,
  ),
);

referenceRequestRouter.post(
  '/:id/response',
  requireRole('customer'),
  validateRequest({
    params: referenceRequestParamsSchema,
    body: createReferenceResponseBodySchema,
  }),
  asyncHandler(
    referenceRequestController.createReferenceResponse,
  ),
);

module.exports = {
  referenceRequestRouter,
  serviceRequestReferenceRouter,
};