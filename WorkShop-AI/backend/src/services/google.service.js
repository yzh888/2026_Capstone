const crypto = require('node:crypto');
const { getGoogleConfig } = require('../config/env');
const { AppError } = require('../utils/app-error');
const { OAuth2Client } = require('google-auth-library');

const googleClient = new OAuth2Client();

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

function createState() {
    return crypto.randomBytes(32).toString('hex');
}

function buildAuthorizationUrl(state) {
    const config = getGoogleConfig();
    const params = new URLSearchParams({
        client_id: config.clientId,
        redirect_uri: config.redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        access_type: 'online',
        prompt: 'select_account',
    });
    return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

async function exchangeCodeForProfile(code) {
    const config = getGoogleConfig();

    const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            code,
            client_id: config.clientId,
            client_secret: config.clientSecret,
            redirect_uri: config.redirectUri,
            grant_type: 'authorization_code',
        }),
    });

    if (!tokenResponse.ok) {
        throw new AppError(401, 'GOOGLE_EXCHANGE_FAILED', 'Google rejected the authorization code.');
    }

    const { access_token: accessToken } = await tokenResponse.json();
    if (!accessToken) {
        throw new AppError(401, 'GOOGLE_EXCHANGE_FAILED', 'Google did not return an access token.');
    }

    const profileResponse = await fetch(GOOGLE_USERINFO_URL, {
        headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!profileResponse.ok) {
        throw new AppError(401, 'GOOGLE_PROFILE_FAILED', 'Google profile could not be retrieved.');
    }

    const profile = await profileResponse.json();

    if (!profile.sub || !profile.email) {
        throw new AppError(401, 'GOOGLE_PROFILE_INCOMPLETE', 'Google profile is missing required fields.');
    }

    if (profile.email_verified !== true) {
        throw new AppError(
            403,
            'GOOGLE_EMAIL_UNVERIFIED',
            'This Google account has an unverified email address and cannot be used to sign in.',
        );
    }

    return {
        providerUserId: profile.sub,
        email: profile.email.toLowerCase(),
        displayName: profile.name || profile.email.split('@')[0],
    };
}

async function verifyGoogleIdToken(idToken) {
  const config = getGoogleConfig();

  try {
    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: config.clientId,
    });

    const payload = ticket.getPayload();

    if (
      !payload?.sub
      || !payload.email
      || payload.email_verified !== true
    ) {
      throw new Error('Incomplete Google identity.');
    }

    return {
      providerUserId: payload.sub,
      email: payload.email.toLowerCase(),
      displayName: payload.name || payload.email.split('@')[0],
    };
  } catch (_error) {
    throw new AppError(
      401,
      'INVALID_GOOGLE_ID_TOKEN',
      'Google identity could not be verified.',
    );
  }
}

module.exports = { buildAuthorizationUrl, createState, exchangeCodeForProfile, verifyGoogleIdToken };