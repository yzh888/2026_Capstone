const authService = require('../services/auth.service');
const userService = require('../services/user.service');

async function register(request, response) {
  const result = await authService.register(request.validated.body);
  response.status(201).json(result);
}

async function login(request, response) {
  const result = await authService.login(request.validated.body);
  response.status(200).json(result);
}

async function refresh(request, response) {
  const result = await authService.refresh(request.validated.body.refreshToken);
  response.status(200).json(result);
}

async function logout(request, response) {
  await authService.logout(request.validated.body.refreshToken);
  response.status(200).json({ message: 'Logged out.' });
}

async function me(request, response) {
  const user = await userService.getCurrentUser(request.auth.userId);
  response.status(200).json({ user });
}

module.exports = { login, logout, me, refresh, register };

