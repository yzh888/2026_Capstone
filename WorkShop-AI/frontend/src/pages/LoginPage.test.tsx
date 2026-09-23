import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import * as authModule from '../auth/AuthContext';
import i18n from '../i18n';
import { LoginPage } from './LoginPage';

const login = vi.fn();
const authValue = { user: null, accessToken: null, isAuthenticated: false, isLoading: false, login, register: vi.fn(), logout: vi.fn(), refresh: vi.fn(), loadCurrentUser: vi.fn(), updateUser: vi.fn() };
const wrongPassword = new ApiError('Email or password is incorrect.', 401, 'INVALID_CREDENTIALS', undefined);

beforeEach(async () => {
  await i18n.changeLanguage('tr');
  localStorage.clear();
  vi.spyOn(authModule, 'useAuth').mockReturnValue(authValue);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  login.mockReset();
});

describe('LoginPage', () => {
  it('shows Turkish when selected and sends the typed credentials unchanged', async () => {
    login.mockRejectedValue(wrongPassword);
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Tekrar hoş geldiniz' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('E-posta adresi'), 'ayse@example.com');
    await userEvent.type(screen.getByLabelText('Şifre'), 'çok-gizli-şifre-123');
    await userEvent.click(screen.getByRole('button', { name: 'Giriş yap' }));

    expect(login).toHaveBeenCalledWith({ email: 'ayse@example.com', password: 'çok-gizli-şifre-123' });
    expect(await screen.findByRole('alert')).toHaveTextContent('E-posta adresi veya şifre hatalı.');
  });

  it('switching to English updates the page and the error already on screen', async () => {
    login.mockRejectedValue(wrongPassword);
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('E-posta adresi'), 'ayse@example.com');
    await userEvent.type(screen.getByLabelText('Şifre'), 'yanlis-sifre-123');
    await userEvent.click(screen.getByRole('button', { name: 'Giriş yap' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('E-posta adresi veya şifre hatalı.');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Dil' }), 'en');

    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Email or password is incorrect.');
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
    expect(localStorage.getItem('workshop-ai.language')).toBe('en');
  });
});
