import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { writeTokens } from '../auth/storage';
import { AuthLayout, AuthLogo } from '../components/AuthLayout';

const oauthErrorMessages: Record<string, string> = {
  GOOGLE_AUTH_DENIED: 'Google sign-in was cancelled.',
  INVALID_OAUTH_STATE:
    'The Google sign-in session expired or could not be verified. Please try again.',
  MISSING_AUTH_CODE:
    'Google did not return the required authorization code.',
  GOOGLE_EXCHANGE_FAILED:
    'Google rejected the authorization response. Please try again.',
  GOOGLE_PROFILE_FAILED:
    'Your Google profile could not be retrieved.',
  GOOGLE_PROFILE_INCOMPLETE:
    'Your Google account did not provide the required profile information.',
  GOOGLE_EMAIL_UNVERIFIED:
    'Your Google account email address has not been verified.',
  ACCOUNT_NOT_AVAILABLE:
    'This WorkShop AI account is currently unavailable.',
  GOOGLE_AUTH_FAILED:
    'Google sign-in could not be completed. Please try again.',
};

export function OAuthCallbackPage() {
  const handled = useRef(false);
  const [error, setError] = useState('');

  useEffect(() => {
   
    //   React StrictMode can run effects more than once during development.
    //   This guard ensures that the OAuth result is processed only once.
   
    if (handled.current) return;
    handled.current = true;

    const params = new URLSearchParams(
      window.location.hash.startsWith('#')
        ? window.location.hash.slice(1)
        : window.location.hash,
    );

    const oauthError = params.get('error');
    const accessToken = params.get('accessToken');
    const refreshToken = params.get('refreshToken');

  
    //   Remove tokens from the visible browser URL immediately.
   
    window.history.replaceState(
      null,
      document.title,
      window.location.pathname,
    );

    if (oauthError) {
      setError(
        oauthErrorMessages[oauthError] ??
          'Google sign-in could not be completed. Please try again.',
      );
      return;
    }

    if (!accessToken || !refreshToken) {
      setError(
        'The Google sign-in response was incomplete. Please try again.',
      );
      return;
    }

    
    //   The current backend callback returns only accessToken and refreshToken.
     
    //   tokenType and expiry-description fields are required by the frontend
    //   AuthTokens type, but the current frontend does not use them when
    //   authenticating requests.
     
    writeTokens({
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      accessExpiresIn: '',
      refreshExpiresIn: '',
    });

    window.location.replace('/');
  }, []);

  return (
    <AuthLayout
      panelTitle="Connecting you to your account."
      panelCopy="We are completing your secure Google sign-in."
    >
      <AuthLogo />

      <header className="auth-heading">
        <h1>{error ? 'Google sign-in failed' : 'Signing you in…'}</h1>

        <p role={error ? 'alert' : undefined}>
          {error || 'Please wait while we finish signing you in.'}
        </p>
      </header>

      {error && (
        <p className="auth-switch">
          <Link to="/login">Return to login</Link>
        </p>
      )}
    </AuthLayout>
  );
}