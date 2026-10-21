const { withTransaction } = require('../config/database');
const campaignRepository = require('../repositories/campaign.repository');
const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');
const { paginationMeta } = require('../validators/common.validators');
const { isValidCampaignWindow } = require('../validators/campaign.validators');

async function requireCurrentAdmin(adminUserId, client) {
  const admin = await userRepository.findAuthStateById(adminUserId, client);
  if (!admin || admin.accountStatus !== 'active') {
    throw new AppError(401, 'ACCOUNT_NOT_AVAILABLE', 'The authenticated account is unavailable.');
  }
  if (!admin.roles.includes('admin')) {
    throw new AppError(403, 'FORBIDDEN', 'An active administrator account is required.');
  }
}

function campaignNotFound() {
  return new AppError(404, 'CAMPAIGN_NOT_FOUND', 'Campaign was not found.');
}

function invalidTarget() {
  return new AppError(400, 'INVALID_CAMPAIGN_TARGET', 'A selected Campaign target was not found.');
}

async function requireTargets(targetType, targetIds, client) {
  if (!await campaignRepository.targetIdsExist(targetType, targetIds, client)) {
    throw invalidTarget();
  }
}

function rethrowCampaignConstraint(error) {
  if (
    error?.code === '23503'
    && ['campaign_categories_category_fk', 'campaign_services_service_fk'].includes(error.constraint)
  ) {
    throw invalidTarget();
  }
  if (
    error?.code === '23514'
    && ['campaigns_time_window_check', 'campaigns_nonempty_targets_check'].includes(error.constraint)
  ) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.');
  }
  throw error;
}

function selectedTargets(body) {
  if (body.categoryIds !== undefined) {
    return { targetType: 'category', targetIds: body.categoryIds };
  }
  if (body.serviceIds !== undefined) {
    return { targetType: 'service', targetIds: body.serviceIds };
  }
  return null;
}

function sameTargetSet(current, targetType, targetIds) {
  if (current.targetType !== targetType) return false;
  const existing = targetType === 'category' ? current.categoryIds : current.serviceIds;
  if (existing.length !== targetIds.length) return false;
  const existingIds = new Set(existing.map((id) => id.toLowerCase()));
  return targetIds.every((id) => existingIds.has(id.toLowerCase()));
}

function changedCampaignFields(current, body) {
  const changes = {};
  for (const field of ['title', 'description', 'isPublished']) {
    if (body[field] !== undefined && body[field] !== current[field]) {
      changes[field] = body[field];
    }
  }
  for (const field of ['startsAt', 'endsAt']) {
    if (body[field] !== undefined
      && new Date(body[field]).getTime() !== new Date(current[field]).getTime()) {
      changes[field] = body[field];
    }
  }
  const targets = selectedTargets(body);
  if (targets && !sameTargetSet(current, targets.targetType, targets.targetIds)) {
    Object.assign(changes, targets);
  }
  return changes;
}

async function withPublicSnapshot(work) {
  return withTransaction(async (client) => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    return work(client);
  });
}

async function listAdminCampaigns(adminUserId, query) {
  await requireCurrentAdmin(adminUserId);
  const result = await campaignRepository.listAdminCampaigns(query);
  return {
    campaigns: result.items,
    pagination: paginationMeta(query, result.total),
  };
}

async function createAdminCampaign(adminUserId, body) {
  const targets = selectedTargets(body);
  try {
    return await withTransaction(async (client) => {
      await requireCurrentAdmin(adminUserId, client);
      await requireTargets(targets.targetType, targets.targetIds, client);
      return campaignRepository.createCampaign(client, {
        title: body.title,
        description: body.description,
        startsAt: body.startsAt,
        endsAt: body.endsAt,
        createdBy: adminUserId,
        ...targets,
      });
    });
  } catch (error) {
    rethrowCampaignConstraint(error);
  }
}

async function updateAdminCampaign(adminUserId, campaignId, body) {
  try {
    return await withTransaction(async (client) => {
      await requireCurrentAdmin(adminUserId, client);
      const locked = await campaignRepository.lockCampaignById(client, campaignId);
      if (!locked) throw campaignNotFound();
      const current = await campaignRepository.findCampaignById(campaignId, client);
      const startsAt = body.startsAt ?? current.startsAt;
      const endsAt = body.endsAt ?? current.endsAt;
      if (!isValidCampaignWindow(startsAt, endsAt)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.');
      }

      const changes = changedCampaignFields(current, body);
      if (Object.keys(changes).length === 0) return current;
      if (changes.targetIds !== undefined) {
        await requireTargets(changes.targetType, changes.targetIds, client);
      }
      const updated = await campaignRepository.updateCampaign(client, campaignId, changes);
      if (!updated) throw campaignNotFound();
      return updated;
    });
  } catch (error) {
    rethrowCampaignConstraint(error);
  }
}

async function listPublicCampaigns(query) {
  return withPublicSnapshot(async (client) => {
    const result = await campaignRepository.listPublicCampaigns(query, client);
    return {
      campaigns: result.items,
      pagination: paginationMeta(query, result.total),
    };
  });
}

async function getPublicCampaign(campaignId) {
  return withPublicSnapshot(async (client) => {
    const campaign = await campaignRepository.findPublicCampaignById(campaignId, client);
    if (!campaign) throw campaignNotFound();
    const categories = await campaignRepository.listPublicCampaignCategories(campaignId, client);
    return { campaign, categories };
  });
}

async function listPublicCampaignServices(campaignId, query) {
  return withPublicSnapshot(async (client) => {
    const campaign = await campaignRepository.findPublicCampaignById(campaignId, client);
    if (!campaign) throw campaignNotFound();
    const result = await campaignRepository.listPublicCampaignServices(campaignId, query, client);
    return {
      results: result.items,
      pagination: paginationMeta(query, result.total),
    };
  });
}

module.exports = {
  createAdminCampaign,
  getPublicCampaign,
  listAdminCampaigns,
  listPublicCampaigns,
  listPublicCampaignServices,
  updateAdminCampaign,
};
