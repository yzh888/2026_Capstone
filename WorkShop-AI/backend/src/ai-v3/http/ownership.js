const { AppError } = require('../../utils/app-error');
const { findUserById } = require('../../repositories/user.repository');

async function requireActiveCustomer(userId, client) {
  const user = await findUserById(userId, client);
  if (!user) throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'Authentication is required.');
  if (user.accountStatus !== 'active') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'An active customer account is required.');
  }
  if (!user.roles.includes('customer')) {
    throw new AppError(403, 'FORBIDDEN', 'A customer account is required.');
  }
}

function assertOwner(conversation, userId) {
  if (!conversation || conversation.user_id !== userId) {
    // Do not disclose whether another user's conversation exists.
    throw new AppError(404, 'AI_CONVERSATION_NOT_FOUND', 'AI conversation not found.');
  }
  return conversation;
}

module.exports = { requireActiveCustomer, assertOwner };
