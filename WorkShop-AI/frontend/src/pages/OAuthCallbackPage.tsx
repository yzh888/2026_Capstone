import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { writeTokens } from '../auth/storage';
import { AuthLayout, AuthLogo } from '../components/AuthLayout';
import { messageForError } from '../utils/errors';

export function OAuthCallbackPage() {
  const handled = useRef(false);
  const [error, setError] = useState('');
  const { t } = useTranslation();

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
      setError(oauthError);
      return;
    }

    if (!accessToken || !refreshToken) {
      setError('OAUTH_RESPONSE_INCOMPLETE');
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
      panelTitle={t('oauth.panelTitle')}
      panelCopy={t('oauth.panelCopy')}
    >
      <AuthLogo />

      <header className="auth-heading">
        <h1>{error ? t('oauth.failedTitle') : t('oauth.pendingTitle')}</h1>

        <p role={error ? 'alert' : undefined}>
          {error ? messageForError(error) : t('oauth.pendingCopy')}
        </p>
      </header>

      {error && (
        <p className="auth-switch">
          <Link to="/login">{t('oauth.returnToLogin')}</Link>
        </p>
      )}
    </AuthLayout>
  );
}