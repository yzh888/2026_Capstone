const userService = require('../services/user.service');

async function getCurrentUser(request, response) {
  const user = await userService.getCurrentUser(request.auth.userId);
  response.status(200).json({ user });
}

async function updateCurrentUser(request, response) {
  const user = await userService.updateCurrentUser(
    request.auth.userId,
    request.validated.body,
  );
  response.status(200).json({ user });
}

async function replaceCurrentUserAvatar(request, response) {
  const user = await userService.replaceCurrentUserAvatar(request.auth.userId, request.file);
  response.status(200).json({ user });
}

async function removeCurrentUserAvatar(request, response) {
  const user = await userService.removeCurrentUserAvatar(request.auth.userId);
  response.status(200).json({ user });
}

module.exports = {
  getCurrentUser,
  removeCurrentUserAvatar,
  replaceCurrentUserAvatar,
  updateCurrentUser,
};

