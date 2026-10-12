function decodeBase64Url(segment) {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return atob(padded);
}

function decodeTokenExpiry(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(decodeURIComponent(
      Array.from(decodeBase64Url(parts[1]), (char) =>
        `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''),
    ));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch (_error) {
    return null;
  }
}

function isTokenExpired(token, skewMs = 0, now = Date.now()) {
  const expiresAt = decodeTokenExpiry(token);
  return expiresAt !== null && expiresAt - skewMs <= now;
}

module.exports = { decodeTokenExpiry, isTokenExpired };
