const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');
const { discardStoredFile } = require('./file.service');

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

/**
 * PUT /users/me/avatar
 * Any signed-in account (customer, provider or admin) can set its own account
 * photo. The file is already on disk when this runs (multer), so every failure
 * path deletes it again. On success the previous photo file is removed.
 */
async function replaceCurrentUserAvatar(userId, file) {
  if (!file) {
    throw new AppError(400, 'FILE_REQUIRED', 'An avatar file must be uploaded in the "file" field.');
  }

  try {
    await getCurrentUser(userId);
    const { found, previousKey } = await userRepository.setUserProfileImage(userId, file.storageKey);
    if (!found) {
      throw new AppError(401, 'ACCOUNT_NOT_AVAILABLE', 'The authenticated account is unavailable.');
    }
    if (previousKey && previousKey !== file.storageKey) {
      await discardStoredFile(previousKey);
    }
  } catch (error) {
    await discardStoredFile(file.storageKey);
    throw error;
  }

  return getCurrentUser(userId);
}

/**
 * DELETE /users/me/avatar
 * Idempotent: removing a photo that is not set still returns 200.
 */
async function removeCurrentUserAvatar(userId) {
  await getCurrentUser(userId);
  const { previousKey } = await userRepository.clearUserProfileImage(userId);
  await discardStoredFile(previousKey);
  return getCurrentUser(userId);
}

module.exports = {
  getCurrentUser,
  removeCurrentUserAvatar,
  replaceCurrentUserAvatar,
  updateCurrentUser,
};

