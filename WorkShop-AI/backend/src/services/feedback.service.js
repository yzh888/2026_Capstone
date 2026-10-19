const { withTransaction } = require('../config/database');
const feedbackRepository = require('../repositories/feedback.repository');
const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');
const { paginationMeta } = require('../validators/common.validators');

async function requireCurrentSubmitter(userId) {
  const user = await userRepository.findAuthStateById(userId);

  if (
    !user
    || user.accountStatus !== 'active'
    || !user.roles.some((role) => role === 'customer' || role === 'provider')
  ) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'An active Customer or Provider account is required.',
    );
  }
}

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

function canMoveTo(currentStatus, nextStatus) {
  return currentStatus === nextStatus
    || (currentStatus === 'pending'
      && (nextStatus === 'in_progress' || nextStatus === 'resolved'))
    || (currentStatus === 'in_progress' && nextStatus === 'resolved');
}

async function createFeedback(userId, body) {
  await requireCurrentSubmitter(userId);
  return feedbackRepository.createFeedback(userId, body);
}

async function listMyFeedback(userId, query) {
  await requireCurrentSubmitter(userId);

  const result = await feedbackRepository.listFeedbackForUser(userId, query);
  return {
    feedback: result.items,
    pagination: paginationMeta(query, result.total),
  };
}

async function listAdminFeedback(adminUserId, query) {
  await requireCurrentAdmin(adminUserId);

  const result = await feedbackRepository.listAdminFeedback(query);
  return {
    feedback: result.items,
    pagination: paginationMeta(query, result.total),
  };
}

async function updateAdminFeedback(adminUserId, feedbackId, body) {
  return withTransaction(async (client) => {
    await requireCurrentAdmin(adminUserId, client);

    const current = await feedbackRepository.findFeedbackByIdForUpdate(
      feedbackId,
      client,
    );
    if (!current) {
      throw new AppError(404, 'FEEDBACK_NOT_FOUND', 'Feedback was not found.');
    }

    const nextStatus = body.status ?? current.status;
    if (!canMoveTo(current.status, nextStatus)) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        'Feedback status does not allow this transition.',
      );
    }

    if (
      nextStatus === current.status
      && (body.adminResponse === undefined
        || body.adminResponse === current.adminResponse)
    ) {
      return current;
    }

    const updated = await feedbackRepository.updateFeedbackByAdmin(
      feedbackId,
      current.status,
      {
        status: nextStatus,
        adminResponse: body.adminResponse,
        adminUserId,
      },
      client,
    );

    if (!updated) {
      throw new AppError(
        409,
        'FEEDBACK_STATE_CHANGED',
        'Feedback changed during this request.',
      );
    }

    return updated;
  });
}

module.exports = {
  createFeedback,
  listAdminFeedback,
  listMyFeedback,
  updateAdminFeedback,
};
