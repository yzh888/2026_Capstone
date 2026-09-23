import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import * as authModule from '../auth/AuthContext';
import i18n from '../i18n';
import { RegisterPage } from './RegisterPage';

const register = vi.fn();
const authValue = { user: null, accessToken: null, isAuthenticated: false, isLoading: false, login: vi.fn(), register, logout: vi.fn(), refresh: vi.fn(), loadCurrentUser: vi.fn(), updateUser: vi.fn() };

beforeEach(async () => {
  await i18n.changeLanguage('tr');
  localStorage.clear();
  vi.spyOn(authModule, 'useAuth').mockReturnValue(authValue);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  register.mockReset();
});

async function fillForm(name: string) {
  await userEvent.type(screen.getByLabelText('Ad soyad'), name);
  await userEvent.type(screen.getByLabelText('E-posta adresi'), 'ayse@example.com');
  await userEvent.type(screen.getByLabelText(/^Şifre/), 'çok-gizli-şifre-123');
  await userEvent.click(screen.getByRole('button', { name: 'Müşteri hesabı oluştur' }));
}

describe('RegisterPage', () => {
  it('shows Turkish when selected and sends the typed details unchanged', async () => {
    register.mockRejectedValue(new ApiError('An account already uses this email.', 409, 'EMAIL_ALREADY_REGISTERED', undefined));
    render(<MemoryRouter><RegisterPage /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Hesabınızı oluşturun' })).toBeInTheDocument();

    await fillForm('Ayşe Çelik');

    expect(register).toHaveBeenCalledWith({ name: 'Ayşe Çelik', email: 'ayse@example.com', password: 'çok-gizli-şifre-123' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu e-posta adresiyle kayıtlı bir hesap zaten var.');
  });

  it('translates a backend validation error for the failing field', async () => {
    register.mockRejectedValue(new ApiError('Request validation failed.', 400, 'VALIDATION_ERROR', {
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed.',
      details: [{ field: 'name', message: 'Too small: expected string to have >=2 characters' }],
    }));
    render(<MemoryRouter><RegisterPage /></MemoryRouter>);

    await fillForm('Ayşe');

    expect(await screen.findByRole('alert')).toHaveTextContent('Ad soyad 2–120 karakter olmalıdır.');
  });

  it('switching to English updates the page and a validation error already on screen', async () => {
    render(<MemoryRouter><RegisterPage /></MemoryRouter>);

    await fillForm(' A');
    expect(await screen.findByRole('alert')).toHaveTextContent('Ad soyad en az 2 karakter olmalıdır.');
    expect(register).not.toHaveBeenCalled();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Dil' }), 'en');

    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Name must contain at least 2 characters.');
    expect(screen.getByRole('button', { name: 'Create customer account' })).toBeInTheDocument();
  });
});
