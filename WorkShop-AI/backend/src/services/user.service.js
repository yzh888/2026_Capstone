const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');

async function getCurrentUser(userId) {
  const user = await userRepository.findUserById(userId);

  if (!user || user.accountStatus !== 'active') {
    throw new AppError(401, 'ACCOUNT_NOT_AVAILABLE', 'The authenticated account is unavailable.');
  }

  return user;
}

async function updateCurrentUser(userId, changes) {
  try {
    const user = await userRepository.updateUser(userId, changes);

    if (!user) {
      throw new AppError(401, 'ACCOUNT_NOT_AVAILABLE', 'The authenticated account is unavailable.');
    }

    return user;
  } catch (error) {
    if (error && error.code === '23505' && error.constraint === 'users_phone_unique') {
      throw new AppError(409, 'PHONE_ALREADY_IN_USE', 'Another account already uses this phone.');
    }
    throw error;
  }
}

module.exports = { getCurrentUser, updateCurrentUser };

