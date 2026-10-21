import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { ApiError } from '../api/client';
import { paymentsApi } from '../api/payments';
import { providerApi } from '../api/provider';
import { useAuth } from '../auth/AuthContext';
import i18n from '../i18n';
import type { Credential, Payment, ProviderProfile, Service, User } from '../types/api';
import { AdminAccountPage, AdminCredentialsPage, AdminPaymentsPage, AdminProvidersPage, AdminServicesPage } from './AdminPages';
import { DashboardPage } from './DashboardPage';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/provider', () => ({ providerApi: { listProfiles: vi.fn(), listAdminServices: vi.fn(), listCredentialsPage: vi.fn() } }));
vi.mock('../api/payments', () => ({ paymentsApi: { list: vi.fn() } }));
vi.mock('../api/support', () => ({ supportApi: {
  unreadMessageNotifications: vi.fn(async () => []),
  customerActivityNotifications: vi.fn(async () => []),
  providerUnreadMessageNotifications: vi.fn(async () => []),
  providerActivityNotifications: vi.fn(async () => ({ requests: [], bookings: [] })),
} }));

const page = (total: number) => ({ page: 1, limit: 20, total, totalPages: 1 });

const adminUser: User = {
  id: 'admin-1', email: 'admin@example.com', phone: null, displayName: 'Ada Admin', accountStatus: 'active',
  roles: ['admin'], createdAt: '2026-01-15T10:00:00Z', updatedAt: '2026-01-15T10:00:00Z',
};

const provider: ProviderProfile = {
  id: 'provider-1', userId: 'user-1', businessName: 'Bright Sparks', profileDescription: null, experienceYears: 7,
  verificationStatus: 'verified', ratingAverage: 4.5, ratingCount: 12, profileImageUrl: null,
  createdAt: '2026-01-15T10:00:00Z', updatedAt: '2026-01-15T10:00:00Z',
};

const service: Service = {
  id: 'service-1', providerId: 'provider-1', categoryId: 'category-1', title: 'Wiring check', description: 'Full home wiring check.',
  priceMinor: 12500, currency: 'USD', skills: ['wiring'], status: 'active',
};

const credential: Credential = {
  id: 'credential-1', providerId: 'provider-1', categoryId: null, credentialTypeCode: 'trade_licence', credentialName: 'Electrical licence',
  issuer: 'State board', issueDate: '2025-03-01', expiryDate: null, verificationStatus: 'pending', verifiedAt: null, isPublic: true,
  createdAt: '2026-01-15T10:00:00Z', updatedAt: '2026-01-15T10:00:00Z',
};

const payment: Payment = {
  id: 'payment-1', bookingId: 'booking-1', payerId: 'payer-1', processor: 'workshop_ai_mock', externalPaymentId: null,
  amountMinor: 12500, currency: 'usd', status: 'succeeded', paidAt: '2026-01-16T10:00:00Z',
  createdAt: '2026-01-15T10:00:00Z', updatedAt: '2026-01-16T10:00:00Z',
};

const serverError = () => new ApiError('An unexpected error occurred.', 500, 'INTERNAL_SERVER_ERROR', { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred.' });

beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ isLoading: false, isAuthenticated: true, user: adminUser } as ReturnType<typeof useAuth>);
  vi.mocked(providerApi.listProfiles).mockResolvedValue({ providers: [provider], pagination: page(1) });
  vi.mocked(providerApi.listAdminServices).mockResolvedValue({ services: [service], pagination: page(1) });
  vi.mocked(providerApi.listCredentialsPage).mockResolvedValue({ credentials: [credential], pagination: page(1) });
  vi.mocked(paymentsApi.list).mockResolvedValue({ payments: [payment], pagination: page(1) });
});

afterEach(async () => {
  cleanup();
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
});

function mount(element: React.ReactNode, path = '/') {
  return render(<MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>);
}

async function switchTo(language: string) {
  await act(async () => { await i18n.changeLanguage(language); });
}

describe('admin providers page', () => {
  it('shows provider records in English', async () => {
    mount(<AdminProvidersPage />);
    expect(await screen.findByRole('heading', { name: 'Bright Sparks' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Service Providers' })).toBeInTheDocument();
    expect(screen.getByText('1 visible records')).toBeInTheDocument();
    expect(screen.getByText('No profile description provided.')).toBeInTheDocument();
    expect(screen.getByText('verified')).toHaveClass('status-chip', 'verified');
    expect(screen.getByText('4.5 (12)')).toBeInTheDocument();
    expect(screen.getByText('7 years')).toBeInTheDocument();
    expect(screen.getByText('15 Jan 2026')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'All visible' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByRole('link', { name: 'Open public profile' })).toHaveAttribute('href', '/providers/provider-1');
    expect(screen.getByRole('link', { name: 'Credentials' })).toHaveAttribute('href', '/admin/credentials?providerId=provider-1');
  });

  it('shows provider records in Turkish and keeps the filter values', async () => {
    await i18n.changeLanguage('tr');
    mount(<AdminProvidersPage />);
    expect(await screen.findByRole('heading', { name: 'Bright Sparks' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hizmet Verenler' })).toBeInTheDocument();
    expect(screen.getByText('1 görünür kayıt')).toBeInTheDocument();
    expect(screen.getByText('doğrulandı')).toHaveClass('status-chip', 'verified');
    expect(screen.getByText('4,5 (12)')).toBeInTheDocument();
    expect(screen.getByText('7 yıl')).toBeInTheDocument();
    expect(screen.getByText('15 Oca 2026')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Doğrulandı' })).toHaveValue('verified');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Doğrulama durumu' }), 'pending');
    expect(providerApi.listProfiles).toHaveBeenLastCalledWith(expect.objectContaining({ verificationStatus: 'pending' }));
  });

  it('keeps the chosen filter when the language changes without requesting again', async () => {
    mount(<AdminProvidersPage />);
    expect(await screen.findByRole('heading', { name: 'Bright Sparks' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Verification status' }), 'pending');
    await waitFor(() => expect(providerApi.listProfiles).toHaveBeenLastCalledWith(expect.objectContaining({ verificationStatus: 'pending' })));
    const requestsBefore = vi.mocked(providerApi.listProfiles).mock.calls.length;
    await switchTo('tr');
    expect(screen.getByRole('combobox', { name: 'Doğrulama durumu' })).toHaveValue('pending');
    expect(providerApi.listProfiles).toHaveBeenCalledTimes(requestsBefore);
  });

  it('updates a visible error when the language changes without requesting again', async () => {
    vi.mocked(providerApi.listProfiles).mockRejectedValue(serverError());
    mount(<AdminProvidersPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('An unexpected error occurred.');
    await switchTo('tr');
    expect(screen.getByRole('alert')).toHaveTextContent('Beklenmeyen bir hata oluştu.');
    expect(providerApi.listProfiles).toHaveBeenCalledTimes(1);
  });

  it('updates the empty message when the language changes without requesting again', async () => {
    vi.mocked(providerApi.listProfiles).mockResolvedValue({ providers: [], pagination: page(0) });
    mount(<AdminProvidersPage />);
    expect(await screen.findByText('No records match the current filter.')).toBeInTheDocument();
    await switchTo('tr');
    expect(screen.getByText('Geçerli filtreyle eşleşen kayıt yok.')).toBeInTheDocument();
    expect(providerApi.listProfiles).toHaveBeenCalledTimes(1);
  });
});

describe('admin services page', () => {
  it('labels the status tabs and summary in both languages', async () => {
    mount(<AdminServicesPage />);
    expect(await screen.findByRole('heading', { name: 'Wiring check' })).toBeInTheDocument();
    const tabs = screen.getByRole('group', { name: 'Service status' });
    expect(within(tabs).getAllByRole('button').map((button) => button.textContent)).toEqual(['active', 'draft', 'inactive', 'archived']);
    expect(screen.getByText('1 active services')).toBeInTheDocument();
    await switchTo('tr');
    const trTabs = screen.getByRole('group', { name: 'Hizmet durumu' });
    expect(within(trTabs).getAllByRole('button').map((button) => button.textContent)).toEqual(['aktif', 'taslak', 'pasif', 'arşivlenmiş']);
    expect(screen.getByText('1 aktif hizmet')).toBeInTheDocument();
    expect(screen.getByText('Fiyat')).toBeInTheDocument();
    await userEvent.click(within(trTabs).getByRole('button', { name: 'taslak' }));
    expect(providerApi.listAdminServices).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'draft' }));
  });
});

describe('admin credentials page', () => {
  it('asks for a provider before loading credentials', async () => {
    mount(<AdminCredentialsPage />);
    expect(await screen.findByRole('option', { name: 'Bright Sparks' })).toBeInTheDocument();
    expect(screen.getByText(/Choose a provider to view credentials/)).toBeInTheDocument();
    await switchTo('tr');
    expect(screen.getByText(/Belgeleri görmek için bir hizmet veren seçin/)).toBeInTheDocument();
    expect(providerApi.listCredentialsPage).not.toHaveBeenCalled();
  });

  it('switches known credential type labels and keeps unknown codes and user text', async () => {
    vi.mocked(providerApi.listCredentialsPage).mockResolvedValue({ pagination: page(1), credentials: [
      { ...credential, id: 'known', credentialTypeCode: 'professional_licence', credentialName: null, issuer: 'Ankara Chamber' },
      { ...credential, id: 'unknown', credentialTypeCode: 'special_permit_x', credentialName: 'My own certificate', issuer: null },
    ] } as never);
    mount(<AdminCredentialsPage />, '/admin/credentials?providerId=provider-1');
    expect((await screen.findAllByText('Professional licence')).length).toBeGreaterThan(0);
    expect(screen.getByText('special permit x')).toBeInTheDocument();

    await switchTo('tr');

    expect(screen.getAllByText('Lisans').length).toBeGreaterThan(0);
    expect(screen.queryByText('Professional licence')).not.toBeInTheDocument();
    expect(screen.getByText('special permit x')).toBeInTheDocument();
    expect(screen.getByText('My own certificate')).toBeInTheDocument();
    expect(screen.getByText('Ankara Chamber')).toBeInTheDocument();
    expect(providerApi.listCredentialsPage).toHaveBeenCalledTimes(1);
  });

  it('shows credential records for the selected provider in Turkish', async () => {
    await i18n.changeLanguage('tr');
    mount(<Routes><Route path="/admin/credentials" element={<AdminCredentialsPage />} /></Routes>, '/admin/credentials?providerId=provider-1');
    expect(await screen.findByText('Electrical licence')).toBeInTheDocument();
    expect(await screen.findByText('Bright Sparks için 1 kayıt')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Veren kurum' })).toBeInTheDocument();
    expect(screen.getByText('beklemede')).toHaveClass('status-chip', 'pending');
    expect(screen.getByText('Herkese açık')).toBeInTheDocument();
    expect(screen.getByText('1 Mar 2025')).toBeInTheDocument();
  });
});

describe('admin payments page', () => {
  it('shows payment records in English', async () => {
    mount(<AdminPaymentsPage />);
    expect(await screen.findByText('Workshop AI Mock')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Payment Records' })).toBeInTheDocument();
    expect(screen.getByText('1 payment records')).toBeInTheDocument();
    expect(screen.getByText('1 records shown')).toBeInTheDocument();
    expect(screen.getByText('USD listed / succeeded')).toBeInTheDocument();
    expect(screen.getByText('No external reference')).toBeInTheDocument();
    expect(screen.getByText('Paid 16 Jan 2026')).toBeInTheDocument();
    expect(screen.getByText('succeeded', { selector: '.status-chip' })).toHaveClass('completed');
    expect(screen.getByRole('option', { name: 'refunded' })).toHaveValue('refunded');
  });

  it('shows payment records in Turkish with raw status values unchanged', async () => {
    await i18n.changeLanguage('tr');
    mount(<AdminPaymentsPage />);
    expect(await screen.findByText('Workshop AI Deneme')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ödeme Kayıtları' })).toBeInTheDocument();
    expect(screen.getByText('1 kayıt gösteriliyor')).toBeInTheDocument();
    expect(screen.getByText('USD listelenen / başarılı')).toBeInTheDocument();
    expect(screen.getByText('Ödeme: 16 Oca 2026')).toBeInTheDocument();
    expect(screen.getByText('başarılı', { selector: '.status-chip' })).toHaveClass('completed');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Ödeme durumu' }), 'iade edildi');
    expect(paymentsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'refunded' }));
  });
});

describe('admin account page', () => {
  it('shows account details in both languages', async () => {
    mount(<AdminAccountPage />);
    expect(screen.getByRole('heading', { name: 'My Account' })).toBeInTheDocument();
    expect(screen.getByText('Not provided')).toBeInTheDocument();
    expect(screen.getByText('active')).toHaveClass('status-chip');
    expect(screen.getByText('admin')).toBeInTheDocument();
    await switchTo('tr');
    expect(screen.getByRole('heading', { name: 'Hesabım' })).toBeInTheDocument();
    expect(screen.getByText('Belirtilmemiş')).toBeInTheDocument();
    expect(screen.getByText('aktif')).toHaveClass('status-chip');
    expect(screen.getByText('yönetici')).toBeInTheDocument();
  });
});

describe('admin dashboard', () => {
  it('shows the overview in English', async () => {
    mount(<DashboardPage role="admin" />);
    expect(screen.getByRole('heading', { name: 'Welcome back, Ada Admin' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Loading current records…');
    expect(await screen.findByText('payment-1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Visible Providers/ })).toHaveAttribute('href', '/admin/providers');
    expect(screen.getByText('succeeded')).toHaveClass('status-chip', 'completed');
    expect(screen.getByText('15 Jan 2026')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Provider credentials' })).toHaveAttribute('href', '/admin/credentials');
  });

  it('shows the overview in Turkish', async () => {
    await i18n.changeLanguage('tr');
    mount(<DashboardPage role="admin" />);
    expect(screen.getByRole('heading', { name: 'Tekrar hoş geldiniz, Ada Admin' })).toBeInTheDocument();
    expect(await screen.findByText('payment-1')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Platforma genel bakış' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Görünür Hizmet Verenler/ })).toBeInTheDocument();
    expect(screen.getByText('başarılı')).toHaveClass('status-chip', 'completed');
    expect(screen.getByText('15 Oca 2026')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tümünü gör' })).toHaveAttribute('href', '/admin/payments');
  });

  it('updates the error and empty messages when the language changes without requesting again', async () => {
    vi.mocked(providerApi.listProfiles).mockRejectedValue(serverError());
    mount(<DashboardPage role="admin" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('An unexpected error occurred.');
    expect(screen.getByText('No payment records are available.')).toBeInTheDocument();
    await switchTo('tr');
    expect(screen.getByRole('alert')).toHaveTextContent('Beklenmeyen bir hata oluştu.');
    expect(screen.getByText('Kullanılabilir ödeme kaydı yok.')).toBeInTheDocument();
    expect(providerApi.listProfiles).toHaveBeenCalledTimes(1);
    expect(paymentsApi.list).toHaveBeenCalledTimes(1);
  });
});

describe('admin route guards', () => {
  it('lets an admin reach the admin pages', async () => {
    mount(<App />, '/admin/payments');
    expect(await screen.findByText('Workshop AI Mock')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Payment Records' })).toHaveClass('active');
  });

  it.each(['/admin', '/admin/providers', '/admin/payments', '/admin/account'])('keeps a customer out of %s', (path) => {
    vi.mocked(useAuth).mockReturnValue({ isLoading: false, isAuthenticated: true, user: { ...adminUser, id: 'customer-1', roles: ['customer'] } } as ReturnType<typeof useAuth>);
    mount(<App />, path);
    expect(screen.getByText('403')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Admin navigation' })).not.toBeInTheDocument();
    expect(providerApi.listProfiles).not.toHaveBeenCalled();
    expect(paymentsApi.list).not.toHaveBeenCalled();
  });

  it('keeps a provider out of the admin workspace', () => {
    vi.mocked(useAuth).mockReturnValue({ isLoading: false, isAuthenticated: true, user: { ...adminUser, id: 'provider-user', roles: ['provider'] } } as ReturnType<typeof useAuth>);
    mount(<App />, '/admin/credentials');
    expect(screen.getByText('403')).toBeInTheDocument();
    expect(providerApi.listCredentialsPage).not.toHaveBeenCalled();
  });
});
