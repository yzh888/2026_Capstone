const { withTransaction } = require('../config/database');
const authRepository = require('../repositories/auth.repository');
const userRepository = require('../repositories/user.repository');
const { disconnectUserSockets } = require('../realtime/realtime.server');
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

function customerNotFound() {
  return new AppError(
    404,
    'CUSTOMER_NOT_FOUND',
    'Customer account was not found.',
  );
}

function invalidStatusTransition() {
  return new AppError(
    409,
    'INVALID_STATUS_TRANSITION',
    'Customer account status does not allow this transition.',
  );
}

async function listAdminCustomers(adminUserId, query) {
  await requireCurrentAdmin(adminUserId);

  const result = await userRepository.listAdminCustomers(query);
  return {
    customers: result.items,
    pagination: paginationMeta(query, result.total),
  };
}

async function getAdminCustomer(adminUserId, customerId) {
  await requireCurrentAdmin(adminUserId);

  const customer = await userRepository.findAdminCustomerById(customerId);
  if (!customer) {
    throw customerNotFound();
  }

  return customer;
}

async function updateAdminCustomerStatus(
  adminUserId,
  customerId,
  { accountStatus },
) {
  if (accountStatus !== 'active' && accountStatus !== 'suspended') {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Request validation failed.',
    );
  }

  const result = await withTransaction(async (client) => {
    await requireCurrentAdmin(adminUserId, client);

    // Serialize status requests for this account, including requests that
    // turn out to be idempotent.
    await client.query(
      'SELECT id FROM users WHERE id = $1 FOR UPDATE',
      [customerId],
    );

    let current = await userRepository.findAdminCustomerById(customerId, client);
    if (!current) {
      throw customerNotFound();
    }

    if (
      current.accountStatus !== 'active'
      && current.accountStatus !== 'suspended'
    ) {
      throw invalidStatusTransition();
    }

    let suspendedNow = false;

    if (current.accountStatus !== accountStatus) {
      const changed = await userRepository.updateAdminCustomerStatus(
        customerId,
        current.accountStatus,
        accountStatus,
        client,
      );

      current = await userRepository.findAdminCustomerById(customerId, client);
      if (!current) {
        throw customerNotFound();
      }

      if (!changed && current.accountStatus !== accountStatus) {
        throw invalidStatusTransition();
      }

      suspendedNow = changed && accountStatus === 'suspended';
    }

    if (suspendedNow) {
      await authRepository.revokeRefreshTokensForUser(client, current.id);
    }

    return { customer: current, suspendedNow };
  });

  if (result.suspendedNow) {
    disconnectUserSockets(result.customer.id);
  }

  return result.customer;
}

module.exports = {
  getAdminCustomer,
  listAdminCustomers,
  updateAdminCustomerStatus,
};