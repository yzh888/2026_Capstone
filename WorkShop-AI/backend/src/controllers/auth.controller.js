const authService = require('../services/auth.service');
const mfaService = require('../services/mfa.service');
const userService = require('../services/user.service');
const crypto = require('node:crypto');
const { buildAuthorizationUrl, createState } = require('../services/google.service');
const { AppError } = require('../utils/app-error');
const { serverConfig } = require('../config/env');

function privateJson(response, statusCode, body) {
  response.set('Cache-Control', 'no-store');
  return response.status(statusCode).json(body);
}

function authenticatedUserId(request) {
  if (!request.auth?.userId) {
    throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'Authentication is required.');
  }
  return request.auth.userId;
}

function authenticatedAccessToken(request) {
  authenticatedUserId(request);
  const authorization = request.get('authorization');
  const match = authorization && authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'Authentication is required.');
  }
  return match[1];
}

async function register(request, response) {
  const result = await authService.register(request.validated.body);
  return privateJson(response, 201, result);
}

async function login(request, response) {
  const result = await authService.login(request.validated.body);
  return privateJson(response, 200, result);
}

async function refresh(request, response) {
  const result = await authService.refresh(request.validated.body.refreshToken);
  return privateJson(response, 200, result);
}

async function logout(request, response) {
  await authService.logout(request.validated.body.refreshToken);
  response.status(200).json({ message: 'Logged out.' });
}

const STATE_COOKIE = 'workshop_oauth_state';
const OAUTH_CALLBACK_PATH = '/auth/callback';

// OAuth is a full-page browser redirect, so the React app that started the
// flow has already been unloaded. Returning JSON here would leave the user
// staring at a raw payload on the API origin, so the browser is sent back to
// the frontend instead. Tokens or MFA challenges travel in the URL fragment
// because fragments are never sent to a server: they stay out of access logs and Referer
// headers. The frontend reads them on mount and clears the hash.
function redirectToFrontend(response, params) {
  const fragment = new URLSearchParams(params).toString();
  response.set('Cache-Control', 'no-store');
  response.redirect(`${serverConfig.frontendUrl}${OAUTH_CALLBACK_PATH}#${fragment}`);
}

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

  // Failures redirect too: an AppError would render JSON on the API origin,
  // which the frontend has no way to see or recover from.
  if (error) {
    return redirectToFrontend(response, { error: 'GOOGLE_AUTH_DENIED' });
  }

  const expectedState = request.cookies?.[STATE_COOKIE];
  response.clearCookie(STATE_COOKIE, { path: '/api/v1/auth' });

  if (
    typeof state !== 'string'
    || typeof expectedState !== 'string'
    || state.length !== expectedState.length
    || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(expectedState))
  ) {
    return redirectToFrontend(response, { error: 'INVALID_OAUTH_STATE' });
  }

  if (typeof code !== 'string' || code.length === 0) {
    return redirectToFrontend(response, { error: 'MISSING_AUTH_CODE' });
  }

  try {
    const result = await authService.loginWithGoogle(code);
    if (result.mfaRequired) {
      return redirectToFrontend(response, {
        mfaRequired: 'true',
        mfaChallenge: result.mfaChallenge,
        mfaExpiresIn: String(result.mfaExpiresIn),
        mfaSetupRequired: String(result.mfaSetupRequired),
        isNewUser: String(result.isNewUser),
      });
    }
    return redirectToFrontend(response, {
      accessToken: result.tokens.accessToken,
      refreshToken: result.tokens.refreshToken,
      isNewUser: String(result.isNewUser),
    });
  } catch (failure) {
    const code_ = failure instanceof AppError ? failure.code : 'GOOGLE_AUTH_FAILED';
    return redirectToFrontend(response, { error: code_ });
  }
}

async function googleMobile(request, response) {
  const result = await authService.loginWithGoogleIdToken(
    request.validated.body.idToken,
  );

  return privateJson(response, 200, result);
}

async function mfaStatus(request, response) {
  const result = await mfaService.getStatus(authenticatedUserId(request));
  return privateJson(response, 200, result);
}

async function mfaSetup(request, response) {
  const result = await mfaService.startEnrollment(authenticatedUserId(request));
  return privateJson(response, 200, result);
}

async function mfaEnable(request, response) {
  const result = await mfaService.confirmEnrollment(
    authenticatedUserId(request), request.validated.body.code,
  );
  return privateJson(response, 200, result);
}

async function mfaVerify(request, response) {
  const { mfaChallenge, code } = request.validated.body;
  const result = await authService.verifyMfaTotp(mfaChallenge, code);
  return privateJson(response, 200, result);
}

async function mfaRecovery(request, response) {
  const { mfaChallenge, recoveryCode } = request.validated.body;
  const result = await authService.recoverMfaLogin(mfaChallenge, recoveryCode);
  return privateJson(response, 200, result);
}

async function mfaAdminSetup(request, response) {
  const result = await mfaService.startAdminEnrollment(request.validated.body.mfaChallenge);
  return privateJson(response, 200, result);
}

async function mfaAdminEnable(request, response) {
  const { mfaChallenge, code } = request.validated.body;
  const result = await mfaService.confirmAdminEnrollment(mfaChallenge, code);
  return privateJson(response, 200, result);
}

async function mfaDisable(request, response) {
  const result = await mfaService.disable(
    authenticatedUserId(request),
    authenticatedAccessToken(request),
    request.validated.body.factor,
  );
  return privateJson(response, 200, result);
}

async function mfaRotateRecoveryCodes(request, response) {
  const result = await mfaService.rotateRecoveryCodes(
    authenticatedUserId(request),
    authenticatedAccessToken(request),
    request.validated.body.factor,
  );
  return privateJson(response, 200, result);
}

async function me(request, response) {
  const user = await userService.getCurrentUser(request.auth.userId);
  response.status(200).json({ user });
}

module.exports = {
  googleCallback,
  googleMobile,
  googleRedirect,
  login,
  logout,
  me,
  mfaAdminEnable,
  mfaAdminSetup,
  mfaDisable,
  mfaEnable,
  mfaRecovery,
  mfaRotateRecoveryCodes,
  mfaSetup,
  mfaStatus,
  mfaVerify,
  refresh,
  register,
};

