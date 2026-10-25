import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import i18n from '../i18n';
import { LoginPage } from './LoginPage';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));

const login = vi.fn();
const signedOut = { user: null, accessToken: null, isAuthenticated: false, isLoading: false, login, register: vi.fn(), logout: vi.fn(), refresh: vi.fn(), loadCurrentUser: vi.fn(), updateUser: vi.fn() };
const wrongPassword = new ApiError('Email or password is incorrect.', 401, 'INVALID_CREDENTIALS', undefined);

afterEach(async () => {
  cleanup();
  login.mockReset();
  localStorage.clear();
  await i18n.changeLanguage('en');
});

it('preserves the booking quote query when authentication rerenders the login page', async () => {
  vi.mocked(useAuth).mockReturnValue({ isLoading: false, user: { roles: ['customer'] } } as ReturnType<typeof useAuth>);
  function Target() { const l = useLocation(); return <p>{l.pathname}{l.search}</p>; }
  render(<MemoryRouter initialEntries={[{ pathname: '/login', state: { from: { pathname: '/customer/bookings/new', search: '?quoteId=accepted-quote' } } }]}><Routes><Route path="/login" element={<LoginPage />} /><Route path="*" element={<Target />} /></Routes></MemoryRouter>);
  expect(await screen.findByText('/customer/bookings/new?quoteId=accepted-quote')).toBeInTheDocument();
});

describe('LoginPage in Turkish', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('tr');
    vi.mocked(useAuth).mockReturnValue(signedOut as unknown as ReturnType<typeof useAuth>);
  });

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

  it('switching to English keeps typed values and updates the error already on screen', async () => {
    login.mockRejectedValue(wrongPassword);
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('E-posta adresi'), 'ayse@example.com');
    await userEvent.type(screen.getByLabelText('Şifre'), 'yanlis-sifre-123');
    await userEvent.click(screen.getByRole('button', { name: 'Giriş yap' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('E-posta adresi veya şifre hatalı.');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Dil' }), 'en');

    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).toHaveValue('ayse@example.com');
    expect(screen.getByRole('alert')).toHaveTextContent('Email or password is incorrect.');
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
    expect(localStorage.getItem('workshop-ai.language')).toBe('en');
  });

  it('shows translated field messages instead of submitting, and keeps typed input when the language changes', async () => {
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    const email = screen.getByLabelText('E-posta adresi');
    await userEvent.type(email, 'ayse');
    await userEvent.click(screen.getByRole('button', { name: 'Giriş yap' }));

    expect(login).not.toHaveBeenCalled();
    expect(email).toHaveFocus();
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription('Geçerli bir e-posta adresi girin.');
    expect(screen.getByLabelText('Şifre')).toHaveAccessibleDescription('Bu alanı doldurun.');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Dil' }), 'en');

    expect(screen.getByLabelText('Email address')).toHaveValue('ayse');
    expect(screen.getByLabelText('Email address')).toHaveAccessibleDescription('Enter a valid email address.');
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Fill in this field.');
  });
});
