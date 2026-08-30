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

module.exports = { getCurrentUser, updateCurrentUser };

