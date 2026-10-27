const mfaRepository = require('../repositories/mfa.repository');
const userRepository = require('../repositories/user.repository');
const { verifyAccessToken } = require('../services/token.service');

// The access token travels in the handshake payload (io(url, { auth: { token } }))
// rather than in the URL, so it does not end up in access logs.
const AUTH_ERROR = 'INVALID_ACCESS_TOKEN';

function readHandshakeToken(socket) {
  const auth = socket.handshake && socket.handshake.auth;

  if (auth && typeof auth.token === 'string' && auth.token.trim() !== '') {
    return auth.token.trim();
  }

  return null;
}

// Identity comes only from the verified token; anything the client says about
// itself in an event payload is ignored.
async function authenticateSocket(socket, next) {
  const token = readHandshakeToken(socket);

  if (!token) {
    return next(new Error(AUTH_ERROR));
  }

  try {
    const payload = verifyAccessToken(token);

    // A token without an expiry could never be disconnected by the expiry timer.
    if (typeof payload.exp !== 'number') {
      throw new Error('Access token has no expiry.');
    }

    const authState = await userRepository.findAuthStateById(payload.sub);
    if (
      !authState
      || authState.accountStatus !== 'active'
      || authState.authVersion !== payload.authVersion
    ) {
      throw new Error('Account is unavailable.');
    }

    const mfaStatus = await mfaRepository.getTotpStatus(authState.id);
    if (
      (authState.roles.includes('admin') || mfaStatus.enabled)
      && (!mfaStatus.enabled || payload.mfaAt === null)
    ) {
      throw new Error('Second-factor authentication is required.');
    }

    const currentRoles = new Set(authState.roles);
    if (payload.roles.includes('admin') && !currentRoles.has('admin')) {
      throw new Error('Admin role has been revoked.');
    }

    socket.data.auth = {
      userId: authState.id,
      roles: payload.roles.filter((role) => currentRoles.has(role)),
      expiresAt: payload.exp * 1000,
    };
    return next();
  } catch (_error) {
    return next(new Error(AUTH_ERROR));
  }
}

module.exports = { AUTH_ERROR, authenticateSocket };
