const { withTransaction } = require('../config/database');
const marketplaceRepository = require('../repositories/marketplace.repository');
const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');
const { paginationMeta } = require('../validators/common.validators');

async function requireCurrentAdmin(adminUserId, client) {
  const admin = await userRepository.findAuthStateById(adminUserId, client);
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

function serviceNotFound() {
  return new AppError(404, 'SERVICE_NOT_FOUND', 'Service was not found.');
}

async function listAdminServices(adminUserId, query) {
  await requireCurrentAdmin(adminUserId);
  const result = await marketplaceRepository.listAdminServices(query);
  return {
    services: result.items,
    pagination: paginationMeta(query, result.total),
  };
}

async function getAdminService(adminUserId, serviceId) {
  await requireCurrentAdmin(adminUserId);
  const service = await marketplaceRepository.findAdminServiceById(serviceId);
  if (!service) throw serviceNotFound();
  return service;
}

async function removeAdminService(adminUserId, serviceId, { reason } = {}) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (!trimmedReason || trimmedReason.length > 1000) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.');
  }

  return withTransaction(async (client) => {
    await requireCurrentAdmin(adminUserId, client);
    const current = await marketplaceRepository.lockServiceById(client, serviceId);
    if (!current) throw serviceNotFound();
    if (current.adminRemovedAt) {
      throw new AppError(
        409,
        'SERVICE_ALREADY_REMOVED',
        'This service has already been removed by an administrator.',
      );
    }

    const changed = await marketplaceRepository.removeServiceByAdmin(
      serviceId,
      trimmedReason,
      client,
    );
    if (!changed) {
      throw new AppError(
        409,
        'SERVICE_STATE_CHANGED',
        'Service state changed during this request.',
      );
    }

    return marketplaceRepository.findAdminServiceById(serviceId, client);
  });
}

module.exports = {
  getAdminService,
  listAdminServices,
  removeAdminService,
};
