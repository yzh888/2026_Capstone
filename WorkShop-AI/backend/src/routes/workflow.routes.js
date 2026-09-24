const express = require('express');
const workflowController = require('../controllers/workflow.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  bookingListQuerySchema,
  bookingParamsSchema,
  createBookingBodySchema,
  createQuoteBodySchema,
  createServiceRequestBodySchema,
  quoteListQuerySchema,
  quoteParamsSchema,
  requestQuoteParamsSchema,
  serviceRequestListQuerySchema,
  serviceRequestParamsSchema,
  updateBookingBodySchema,
  updateQuoteBodySchema,
  updateServiceRequestBodySchema,
  updateProviderResponseBodySchema,
  requestInformationBodySchema,
} = require('../validators/workflow.validators');

const serviceRequestRouter = express.Router();
serviceRequestRouter.use(authenticate);
serviceRequestRouter.post(
  '/',
  requireRole('customer'),
  validateRequest({ body: createServiceRequestBodySchema }),
  asyncHandler(workflowController.createServiceRequest),
);
serviceRequestRouter.get(
  '/',
  validateRequest({ query: serviceRequestListQuerySchema }),
  asyncHandler(workflowController.listServiceRequests),
);
serviceRequestRouter.post(
  '/:requestId/quotes',
  requireRole('provider'),
  validateRequest({ params: requestQuoteParamsSchema, body: createQuoteBodySchema }),
  asyncHandler(workflowController.createQuote),
);
serviceRequestRouter.get(
  '/:requestId/quotes',
  validateRequest({ params: requestQuoteParamsSchema, query: quoteListQuerySchema }),
  asyncHandler(workflowController.listQuotes),
);
serviceRequestRouter.patch(
  '/:id/provider-response',
  requireRole('provider'),
  validateRequest({
    params: serviceRequestParamsSchema,
    body: updateProviderResponseBodySchema,
  }),
  asyncHandler(
    workflowController.updateProviderResponse,
  ),
);
serviceRequestRouter.post(
  '/:id/information-requests',
  requireRole('provider'),
  validateRequest({
    params: serviceRequestParamsSchema,
    body: requestInformationBodySchema,
  }),
  asyncHandler(
    workflowController.requestInformation,
  ),
);
serviceRequestRouter.get(
  '/:id',
  validateRequest({ params: serviceRequestParamsSchema }),
  asyncHandler(workflowController.getServiceRequest),
);
serviceRequestRouter.patch(
  '/:id',
  requireRole('customer'),
  validateRequest({ params: serviceRequestParamsSchema, body: updateServiceRequestBodySchema }),
  asyncHandler(workflowController.updateServiceRequest),
);

const quoteRouter = express.Router();
quoteRouter.use(authenticate);
quoteRouter.get(
  '/',
  requireRole('provider'),
  validateRequest({ query: quoteListQuerySchema }),
  asyncHandler(workflowController.listProviderQuotes),
);
quoteRouter.get(
  '/:id',
  validateRequest({ params: quoteParamsSchema }),
  asyncHandler(workflowController.getQuote),
);
quoteRouter.patch(
  '/:id',
  validateRequest({ params: quoteParamsSchema, body: updateQuoteBodySchema }),
  asyncHandler(workflowController.updateQuote),
);

const bookingRouter = express.Router();
bookingRouter.use(authenticate);
bookingRouter.post(
  '/',
  requireRole('customer'),
  validateRequest({ body: createBookingBodySchema }),
  asyncHandler(workflowController.createBooking),
);
bookingRouter.get(
  '/',
  validateRequest({ query: bookingListQuerySchema }),
  asyncHandler(workflowController.listBookings),
);
bookingRouter.get(
  '/:id',
  validateRequest({ params: bookingParamsSchema }),
  asyncHandler(workflowController.getBooking),
);
bookingRouter.patch(
  '/:id',
  validateRequest({ params: bookingParamsSchema, body: updateBookingBodySchema }),
  asyncHandler(workflowController.updateBooking),
);

module.exports = { bookingRouter, quoteRouter, serviceRequestRouter };
