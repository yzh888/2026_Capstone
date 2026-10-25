import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { OAuthCallbackPage } from './OAuthCallbackPage';

beforeEach(async () => {
  await i18n.changeLanguage('tr');
  localStorage.clear();
});

afterEach(() => cleanup());

describe('OAuthCallbackPage', () => {
  it('shows the Google error in Turkish and re-translates it when the language changes', async () => {
    window.location.hash = '#error=GOOGLE_AUTH_DENIED';
    render(<MemoryRouter><OAuthCallbackPage /></MemoryRouter>);

    expect(await screen.findByRole('alert')).toHaveTextContent('Google ile giriş iptal edildi.');
    expect(screen.getByRole('heading', { name: 'Google ile giriş başarısız oldu' })).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Dil' }), 'en');

    expect(screen.getByRole('alert')).toHaveTextContent('Google sign-in was cancelled.');
    expect(screen.getByRole('link', { name: 'Return to login' })).toBeInTheDocument();
  });
});
