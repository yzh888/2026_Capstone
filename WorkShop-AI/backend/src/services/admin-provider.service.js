const { withTransaction } = require('../config/database');
const providerRepository = require('../repositories/provider.repository');
const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');
const { paginationMeta } = require('../validators/common.validators');

async function requireCurrentAdmin(adminUserId, client) {
  const admin = await userRepository.findAuthStateById(
    adminUserId,
    client,
  );

  if (
    !admin
    || admin.accountStatus !== 'active'
    || !admin.roles.includes('admin')
  ) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'An active administrator account is required.',
    );
  }
}

function providerNotFound() {
  return new AppError(
    404,
    'PROVIDER_NOT_FOUND',
    'Provider profile was not found.',
  );
}

async function listAdminProviders(adminUserId, query) {
  await requireCurrentAdmin(adminUserId);

  const result = await providerRepository.listAdminProviders(query);

  return {
    providers: result.items,
    pagination: paginationMeta(query, result.total),
  };
}

async function getAdminProvider(adminUserId, providerId) {
  await requireCurrentAdmin(adminUserId);

  const provider = await providerRepository.findAdminProviderById(
    providerId,
  );

  if (!provider) {
    throw providerNotFound();
  }

  return provider;
}

async function updateAdminProviderStatus(
  adminUserId,
  providerId,
  { operationalStatus } = {},
) {
  if (
    operationalStatus !== 'active'
    && operationalStatus !== 'suspended'
  ) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Request validation failed.',
    );
  }

  return withTransaction(async (client) => {
    await requireCurrentAdmin(adminUserId, client);

    // Serialize status changes for this Provider, including repeated requests.
    const current = await providerRepository.lockProviderById(
      client,
      providerId,
    );

    if (!current) {
      throw providerNotFound();
    }

    if (current.operationalStatus !== operationalStatus) {
      const changed =
        await providerRepository.updateAdminProviderOperationalStatus(
          providerId,
          current.operationalStatus,
          operationalStatus,
          client,
        );

      if (!changed) {
        throw new AppError(
          409,
          'PROVIDER_STATE_CHANGED',
          'Provider operating status changed during this request.',
        );
      }
    }

    const updated = await providerRepository.findAdminProviderById(
      providerId,
      client,
    );

    if (!updated) {
      throw providerNotFound();
    }

    return updated;
  });
}

module.exports = {
  getAdminProvider,
  listAdminProviders,
  updateAdminProviderStatus,
};