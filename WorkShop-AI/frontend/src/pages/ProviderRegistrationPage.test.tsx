import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { providerApi } from '../api/provider';
import * as authModule from '../auth/AuthContext';
import i18n from '../i18n';
import type { User } from '../types/api';
import { ProviderRegistrationPage } from './ProviderRegistrationPage';

vi.mock('../api/provider', () => ({ providerApi: { createProfile: vi.fn() } }));

const user: User = { id: '1', email: 'ayse@example.com', phone: null, displayName: 'Ayşe Çelik', accountStatus: 'active', roles: ['customer'], createdAt: '', updatedAt: '' };
const authValue = { user, accessToken: 'token', isAuthenticated: true, isLoading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), refresh: vi.fn(), loadCurrentUser: vi.fn(), updateUser: vi.fn() };

beforeEach(async () => {
  await i18n.changeLanguage('tr');
  localStorage.clear();
  vi.spyOn(authModule, 'useAuth').mockReturnValue(authValue);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(providerApi.createProfile).mockReset();
});

describe('ProviderRegistrationPage', () => {
  it('shows Turkish when selected, sends the typed profile unchanged and shows the API message after switching to English', async () => {
    vi.mocked(providerApi.createProfile).mockRejectedValue(new ApiError('This user already has a provider profile.', 409, 'PROVIDER_PROFILE_EXISTS', undefined));
    render(<MemoryRouter><ProviderRegistrationPage /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Bize hizmetlerinizden bahsedin' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('İşletme adı'), 'Ayşe Temizlik');
    await userEvent.type(screen.getByLabelText(/^Profil açıklaması/), 'Ev temizliği ve ütü');
    const experience = screen.getByLabelText(/^Deneyim yılı/);
    await userEvent.clear(experience);
    await userEvent.type(experience, '5');
    await userEvent.click(screen.getByRole('button', { name: 'Hizmet veren kaydını tamamla' }));

    expect(providerApi.createProfile).toHaveBeenCalledWith({ businessName: 'Ayşe Temizlik', profileDescription: 'Ev temizliği ve ütü', experienceYears: 5 });
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu hesabın zaten bir hizmet veren profili var.');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Dil' }), 'en');

    expect(screen.getByRole('heading', { name: 'Tell us about your services' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('This user already has a provider profile.');
  });

  it('shows translated field messages instead of submitting and keeps typed values after switching language', async () => {
    render(<MemoryRouter><ProviderRegistrationPage /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('İşletme adı'), 'A');
    const experience = screen.getByLabelText(/^Deneyim yılı/);
    await userEvent.clear(experience);
    await userEvent.type(experience, '101');
    await userEvent.click(screen.getByRole('button', { name: 'Hizmet veren kaydını tamamla' }));

    expect(providerApi.createProfile).not.toHaveBeenCalled();
    expect(screen.getByLabelText('İşletme adı')).toHaveFocus();
    expect(screen.getByLabelText('İşletme adı')).toHaveAccessibleDescription('İşletme adı en az 2 karakter olmalıdır.');
    expect(experience).toHaveAccessibleDescription('Deneyim yılı 0 ile 100 arasında bir tam sayı olmalıdır.');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Dil' }), 'en');

    expect(screen.getByLabelText('Business name')).toHaveValue('A');
    expect(screen.getByLabelText(/^Years of experience/)).toHaveValue(101);
    expect(screen.getByLabelText(/^Years of experience/)).toHaveAccessibleDescription('Years of experience must be a whole number between 0 and 100.');
  });
});
