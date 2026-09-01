const { withTransaction } = require('../config/database');
const providerRepository = require('../repositories/provider.repository');
const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');
const { recordInteraction } = require('./interaction.service');
const { paginationMeta } = require('../validators/common.validators');

async function createProviderProfile(userId, profile) {
  try {
    return await withTransaction(async (client) => {
      const user = await userRepository.findUserById(userId, client);
      if (!user || user.accountStatus !== 'active') {
        throw new AppError(401, 'ACCOUNT_NOT_AVAILABLE', 'The authenticated account is unavailable.');
      }

      const provider = await providerRepository.createProvider(client, userId, profile);
      await userRepository.assignRoleByCode(client, userId, 'provider');
      return provider;
    });
  } catch (error) {
    if (error && error.code === '23505' && error.constraint === 'providers_user_unique') {
      throw new AppError(409, 'PROVIDER_PROFILE_EXISTS', 'This user already has a provider profile.');
    }
    throw error;
  }
}

async function getProviderProfile(providerId) {
  const provider = await providerRepository.findProviderById(providerId);
  if (!provider) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
  }
  await recordInteraction({ type: 'view_provider', providerId: provider.id });
  return provider;
}

async function updateProviderProfile(providerId, userId, roles, changes) {
  const provider = await providerRepository.findProviderById(providerId);

  if (!provider) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider profile was not found.');
  }

  if (provider.userId !== userId && !roles.includes('admin')) {
    throw new AppError(403, 'FORBIDDEN', 'You cannot update another provider profile.');
  }

  return providerRepository.updateProvider(providerId, changes);
}

async function getCurrentProviderProfile(userId) {
  const provider = await providerRepository.findProviderByUserId(userId);

  if (!provider) {
    throw new AppError(
      404,
      'PROVIDER_PROFILE_NOT_FOUND',
      'The authenticated user does not have a provider profile.',
    );
  }

  return provider;
}

async function updateCurrentProviderProfile(userId, changes) {
  const provider = await getCurrentProviderProfile(userId);
  return providerRepository.updateProvider(provider.id, changes);
}

async function listProviderProfiles(query) {
  const result = await providerRepository.listProviders(query);

  return {
    providers: result.items,
    pagination: paginationMeta(query, result.total),
  };
}

module.exports = { createProviderProfile,  getCurrentProviderProfile, getProviderProfile, listProviderProfiles, updateCurrentProviderProfile, updateProviderProfile };
