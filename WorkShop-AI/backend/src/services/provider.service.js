const { withTransaction } = require('../config/database');
const { toPublicUrl } = require('../config/storage');
const providerRepository = require('../repositories/provider.repository');
const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');
const { discardStoredFile } = require('./file.service');
const { recordInteraction } = require('./interaction.service');
const { paginationMeta } = require('../validators/common.validators');

function toProviderResponse(provider) {
  if (!provider) {
    return null;
  }

  const {
    profileImageStorageKey,
    ...safeProvider
  } = provider;

  return {
    ...safeProvider,
    profileImageUrl: toPublicUrl(profileImageStorageKey),
  };
}

async function findCurrentProviderOrThrow(userId) {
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

async function requireOwnedProvider(providerId, userId, roles) {
  const provider = await providerRepository.findProviderById(providerId);

  if (!provider) {
    throw new AppError(
      404,
      'PROVIDER_NOT_FOUND',
      'Provider profile was not found.',
    );
  }

  const isOwner = provider.userId === userId;
  const isAdmin = roles.includes('admin');

  if (!isOwner && !isAdmin) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You cannot update another provider profile.',
    );
  }

  return provider;
}

async function createProviderProfile(userId, profile) {
  try {
    const provider = await withTransaction(async (client) => {
      const user = await userRepository.findUserById(userId, client);

      if (!user || user.accountStatus !== 'active') {
        throw new AppError(
          401,
          'ACCOUNT_NOT_AVAILABLE',
          'The authenticated account is unavailable.',
        );
      }

      const createdProvider = await providerRepository.createProvider(
        client,
        userId,
        profile,
      );

      await userRepository.assignRoleByCode(
        client,
        userId,
        'provider',
      );

      return createdProvider;
    });

    return toProviderResponse(provider);
  } catch (error) {
    if (
      error
      && error.code === '23505'
      && error.constraint === 'providers_user_unique'
    ) {
      throw new AppError(
        409,
        'PROVIDER_PROFILE_EXISTS',
        'This user already has a provider profile.',
      );
    }

    throw error;
  }
}

async function getProviderProfile(providerId) {
  const provider = await providerRepository.findProviderById(providerId);

  if (!provider) {
    throw new AppError(
      404,
      'PROVIDER_NOT_FOUND',
      'Provider profile was not found.',
    );
  }

  await recordInteraction({
    type: 'view_provider',
    providerId: provider.id,
  });

  return toProviderResponse(provider);
}

async function updateProviderProfile(
  providerId,
  userId,
  roles,
  changes,
) {
  await requireOwnedProvider(
    providerId,
    userId,
    roles,
  );

  const updatedProvider = await providerRepository.updateProvider(
    providerId,
    changes,
  );

  return toProviderResponse(updatedProvider);
}

async function getCurrentProviderProfile(userId) {
  const provider = await findCurrentProviderOrThrow(userId);

  return toProviderResponse(provider);
}

async function updateCurrentProviderProfile(userId, changes) {
  const provider = await findCurrentProviderOrThrow(userId);

  const updatedProvider = await providerRepository.updateProvider(
    provider.id,
    changes,
  );

  return toProviderResponse(updatedProvider);
}

async function listProviderProfiles(query) {
  const result = await providerRepository.listProviders(query);

  return {
    providers: result.items.map(toProviderResponse),
    pagination: paginationMeta(query, result.total),
  };
}

async function replaceProviderAvatar(
  providerId,
  userId,
  roles,
  file,
) {
  if (!file) {
    throw new AppError(
      400,
      'FILE_REQUIRED',
      'An avatar file must be uploaded in the "file" field.',
    );
  }

  try {
    const currentProvider = await requireOwnedProvider(
      providerId,
      userId,
      roles,
    );

    const updatedProvider =
      await providerRepository.setProviderProfileImage(
        providerId,
        file.storageKey,
      );

    await discardStoredFile(
      currentProvider.profileImageStorageKey,
    );

    return toProviderResponse(updatedProvider);
  } catch (error) {
    await discardStoredFile(file.storageKey);
    throw error;
  }
}

async function removeProviderAvatar(
  providerId,
  userId,
  roles,
) {
  const currentProvider = await requireOwnedProvider(
    providerId,
    userId,
    roles,
  );

  const updatedProvider =
    await providerRepository.clearProviderProfileImage(providerId);

  await discardStoredFile(
    currentProvider.profileImageStorageKey,
  );

  return toProviderResponse(updatedProvider);
}

module.exports = {
  createProviderProfile,
  getCurrentProviderProfile,
  getProviderProfile,
  listProviderProfiles,
  removeProviderAvatar,
  replaceProviderAvatar,
  updateCurrentProviderProfile,
  updateProviderProfile,
};