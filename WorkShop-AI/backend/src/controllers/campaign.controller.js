const campaignService = require('../services/campaign.service');

async function listAdminCampaigns(request, response) {
  const result = await campaignService.listAdminCampaigns(
    request.auth.userId,
    request.validated.query,
  );
  response.status(200).json(result);
}

async function createAdminCampaign(request, response) {
  const campaign = await campaignService.createAdminCampaign(
    request.auth.userId,
    request.validated.body,
  );
  response.status(201).json({ campaign });
}

async function updateAdminCampaign(request, response) {
  const campaign = await campaignService.updateAdminCampaign(
    request.auth.userId,
    request.validated.params.campaignId,
    request.validated.body,
  );
  response.status(200).json({ campaign });
}

async function listPublicCampaigns(request, response) {
  const result = await campaignService.listPublicCampaigns(request.validated.query);
  response.status(200).json(result);
}

async function getPublicCampaign(request, response) {
  const result = await campaignService.getPublicCampaign(
    request.validated.params.campaignId,
  );
  response.status(200).json(result);
}

async function listPublicCampaignServices(request, response) {
  const result = await campaignService.listPublicCampaignServices(
    request.validated.params.campaignId,
    request.validated.query,
  );
  response.status(200).json(result);
}

module.exports = {
  createAdminCampaign,
  getPublicCampaign,
  listAdminCampaigns,
  listPublicCampaigns,
  listPublicCampaignServices,
  updateAdminCampaign,
};
