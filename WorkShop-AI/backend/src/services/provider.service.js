const { withTransaction } = require('../config/database');
const { toPublicUrl } = require('../config/storage');
const marketplaceRepository = require('../repositories/marketplace.repository');
const providerRepository = require('../repositories/provider.repository');
const verificationRepository = require('../repositories/provider-verification.repository');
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

function toOwnerBusinessDetailsResponse(details) {
  if (!details) {
    return null;
  }

  const {
    id: _id,
    providerId: _providerId,
    ...ownerDetails
  } = details;

  return ownerDetails;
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

async function requireActiveProviderUser(userId, client) {
  const user = await userRepository.findUserById(userId, client);

  if (
    !user
    || user.accountStatus !== 'active'
    || !user.roles.includes('provider')
  ) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'An active provider account is required.',
    );
  }

  return user;
}

async function lockProviderForProfileMutation(
  client,
  providerId,
  userId,
  allowAdmin,
) {
  const provider = await providerRepository.lockProviderById(
    client,
    providerId,
  );

  if (!provider) {
    throw new AppError(
      404,
      'PROVIDER_NOT_FOUND',
      'Provider profile was not found.',
    );
  }

  const user = await userRepository.findUserById(userId, client);
  const isOwner = (
    provider.userId === userId
    && user?.roles.includes('provider')
  );
  const isAdmin = (
    allowAdmin
    && user?.roles.includes('admin')
  );

  if (
    !user
    || user.accountStatus !== 'active'
    || (!isOwner && !isAdmin)
  ) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You cannot update this provider profile.',
    );
  }

  const pendingSubmissionId =
    await verificationRepository.findPendingSubmissionByProviderId(
      provider.id,
      client,
    );

  if (pendingSubmissionId) {
    throw new AppError(
      409,
      'VERIFICATION_ALREADY_PENDING',
      'Business information cannot be changed while verification is pending.',
    );
  }

  return provider;
}

async function assertApprovedSnapshotForVerifiedProfile(
  provider,
  client,
) {
  if (provider.verificationStatus !== 'verified') {
    return;
  }

  const approved = await verificationRepository.listSubmissions(
    {
      providerId: provider.id,
      status: 'verified',
      page: 1,
      limit: 1,
    },
    client,
  );
  const latestApproved = approved.items[0];
  const snapshot = latestApproved
    ? await verificationRepository.findSubmissionSnapshot(
        latestApproved.id,
        client,
      )
    : null;

  if (!snapshot) {
    throw new AppError(
      409,
      'VERIFICATION_SNAPSHOT_REQUIRED',
      'An approved business snapshot is required before changing a verified public profile.',
    );
  }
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
  const provider = await providerRepository.findPublicProviderById(
    providerId,
  );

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
  _roles,
  changes,
) {
  const updatedProvider = await withTransaction(async (client) => {
    const provider = await lockProviderForProfileMutation(
      client,
      providerId,
      userId,
      true,
    );

    await assertApprovedSnapshotForVerifiedProfile(
      provider,
      client,
    );

    return providerRepository.updateProvider(
      provider.id,
      changes,
      client,
    );
  });

  return toProviderResponse(updatedProvider);
}

async function getCurrentProviderProfile(userId) {
  const provider = await findCurrentProviderOrThrow(userId);

  return toProviderResponse(provider);
}

async function updateCurrentProviderProfile(userId, changes) {
  const updatedProvider = await withTransaction(async (client) => {
    const current = await providerRepository.findProviderByUserId(
      userId,
      client,
    );

    if (!current) {
      throw new AppError(
        404,
        'PROVIDER_PROFILE_NOT_FOUND',
        'The authenticated user does not have a provider profile.',
      );
    }

    const provider = await lockProviderForProfileMutation(
      client,
      current.id,
      userId,
      false,
    );

    await assertApprovedSnapshotForVerifiedProfile(
      provider,
      client,
    );

    return providerRepository.updateProvider(
      provider.id,
      changes,
      client,
    );
  });

  return toProviderResponse(updatedProvider);
}

async function getCurrentProviderBusinessDetails(userId) {
  await requireActiveProviderUser(userId);

  const provider = await findCurrentProviderOrThrow(userId);
  const details =
    await verificationRepository.findBusinessDetailsByProviderId(
      provider.id,
    );

  return toOwnerBusinessDetailsResponse(details);
}

async function putCurrentProviderBusinessDetails(userId, details) {
  return withTransaction(async (client) => {
    const current = await providerRepository.findProviderByUserId(
      userId,
      client,
    );

    if (!current) {
      throw new AppError(
        404,
        'PROVIDER_PROFILE_NOT_FOUND',
        'The authenticated user does not have a provider profile.',
      );
    }

    const provider = await lockProviderForProfileMutation(
      client,
      current.id,
      userId,
      false,
    );

    if (details.registeredLocationId !== null) {
      const location = await marketplaceRepository.findLocationForUser(
        details.registeredLocationId,
        userId,
        client,
      );

      if (!location) {
        throw new AppError(
          400,
          'INVALID_REGISTERED_LOCATION',
          'The registered location is unavailable to this provider.',
        );
      }
    }

    const saved = await providerRepository.putProviderBusinessDetails(
      client,
      provider.id,
      details,
    );

    return toOwnerBusinessDetailsResponse(saved);
  });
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
  getCurrentProviderBusinessDetails,
  getCurrentProviderProfile,
  getProviderProfile,
  listProviderProfiles,
  putCurrentProviderBusinessDetails,
  removeProviderAvatar,
  replaceProviderAvatar,
  updateCurrentProviderProfile,
  updateProviderProfile,
};