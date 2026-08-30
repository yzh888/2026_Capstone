const authService = require('../services/auth.service');
const userService = require('../services/user.service');
const crypto = require('node:crypto');
const { buildAuthorizationUrl, createState } = require('../services/google.service');
const { AppError } = require('../utils/app-error');
const { serverConfig } = require('../config/env');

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

const STATE_COOKIE = 'workshop_oauth_state';

function googleRedirect(request, response) {
  const state = createState();

  response.cookie(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: serverConfig.nodeEnv === 'production',
    maxAge: 10 * 60 * 1000,
    path: '/api/v1/auth',
  });

  response.redirect(buildAuthorizationUrl(state));
}

async function googleCallback(request, response) {
  const { code, state, error } = request.query;

  if (error) {
    throw new AppError(401, 'GOOGLE_AUTH_DENIED', 'Google sign-in was cancelled or denied.');
  }

  const expectedState = request.cookies?.[STATE_COOKIE];
  response.clearCookie(STATE_COOKIE, { path: '/api/v1/auth' });

  if (
    typeof state !== 'string'
    || typeof expectedState !== 'string'
    || state.length !== expectedState.length
    || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(expectedState))
  ) {
    throw new AppError(401, 'INVALID_OAUTH_STATE', 'The sign-in request could not be verified.');
  }

  if (typeof code !== 'string' || code.length === 0) {
    throw new AppError(400, 'MISSING_AUTH_CODE', 'Google did not return an authorization code.');
  }

  const result = await authService.loginWithGoogle(code);
  response.status(200).json(result);
}

async function me(request, response) {
  const user = await userService.getCurrentUser(request.auth.userId);
  response.status(200).json({ user });
}

module.exports = { googleCallback, googleRedirect, login, logout, me, refresh, register };

