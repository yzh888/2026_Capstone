const express = require('express');
const campaignController = require('../controllers/campaign.controller');
const { authenticate } = require('../middleware/authenticate');
const { requireRole } = require('../middleware/require-role');
const { validateRequest } = require('../middleware/validate-request');
const { asyncHandler } = require('../utils/async-handler');
const {
  adminCampaignListQuerySchema,
  campaignListQuerySchema,
  campaignParamsSchema,
  campaignServicesQuerySchema,
  createCampaignBodySchema,
  updateCampaignBodySchema,
} = require('../validators/campaign.validators');

const adminCampaignRouter = express.Router();
adminCampaignRouter.use(authenticate, requireRole('admin'));

adminCampaignRouter.get(
  '/',
  validateRequest({ query: adminCampaignListQuerySchema }),
  asyncHandler(campaignController.listAdminCampaigns),
);

adminCampaignRouter.post(
  '/',
  validateRequest({ body: createCampaignBodySchema }),
  asyncHandler(campaignController.createAdminCampaign),
);

adminCampaignRouter.patch(
  '/:campaignId',
  validateRequest({ params: campaignParamsSchema, body: updateCampaignBodySchema }),
  asyncHandler(campaignController.updateAdminCampaign),
);

const campaignRouter = express.Router();

campaignRouter.get(
  '/',
  validateRequest({ query: campaignListQuerySchema }),
  asyncHandler(campaignController.listPublicCampaigns),
);

campaignRouter.get(
  '/:campaignId/services',
  validateRequest({ params: campaignParamsSchema, query: campaignServicesQuerySchema }),
  asyncHandler(campaignController.listPublicCampaignServices),
);

campaignRouter.get(
  '/:campaignId',
  validateRequest({ params: campaignParamsSchema }),
  asyncHandler(campaignController.getPublicCampaign),
);

module.exports = { adminCampaignRouter, campaignRouter };
