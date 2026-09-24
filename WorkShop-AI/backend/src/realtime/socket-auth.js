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
function authenticateSocket(socket, next) {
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

    socket.data.auth = {
      userId: payload.sub,
      roles: payload.roles,
      expiresAt: payload.exp * 1000,
    };
    return next();
  } catch (_error) {
    return next(new Error(AUTH_ERROR));
  }
}

module.exports = { AUTH_ERROR, authenticateSocket };
