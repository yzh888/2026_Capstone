const express = require('express');
const verificationController = require(
  '../controllers/provider-verification.controller',
);
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require(
  '../middleware/validate-request',
);
const { asyncHandler } = require('../utils/async-handler');
const {
  adminSubmissionListQuerySchema,
  createSubmissionBodySchema,
  decideSubmissionBodySchema,
  providerSubmissionListQuerySchema,
  submissionParamsSchema,
} = require(
  '../validators/provider-verification.validators',
);

const providerVerificationRouter = express.Router();

providerVerificationRouter.post(
  '/me/verification-submissions',
  authenticate,
  requireRole('provider'),
  validateRequest({
    body: createSubmissionBodySchema,
  }),
  asyncHandler(
    verificationController.submitProviderVerification,
  ),
);

providerVerificationRouter.get(
  '/me/verification-submissions',
  authenticate,
  requireRole('provider'),
  validateRequest({
    query: providerSubmissionListQuerySchema,
  }),
  asyncHandler(
    verificationController.listProviderSubmissions,
  ),
);

const adminProviderVerificationRouter = express.Router();

adminProviderVerificationRouter.use(
  authenticate,
  requireRole('admin'),
);

adminProviderVerificationRouter.get(
  '/',
  validateRequest({
    query: adminSubmissionListQuerySchema,
  }),
  asyncHandler(
    verificationController.listAdminSubmissions,
  ),
);

adminProviderVerificationRouter.get(
  '/:submissionId',
  validateRequest({
    params: submissionParamsSchema,
  }),
  asyncHandler(
    verificationController.getAdminSubmission,
  ),
);

adminProviderVerificationRouter.post(
  '/:submissionId/decision',
  validateRequest({
    params: submissionParamsSchema,
    body: decideSubmissionBodySchema,
  }),
  asyncHandler(
    verificationController.decideProviderVerification,
  ),
);

module.exports = {
  adminProviderVerificationRouter,
  providerVerificationRouter,
};