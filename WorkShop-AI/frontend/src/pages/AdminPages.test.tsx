import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { apiRequest, ApiError } from '../api/client';
import { paymentsApi } from '../api/payments';
import { bookingsApi } from '../api/bookings';
import { providerApi } from '../api/provider';
import { adminCredentialsApi } from '../api/adminCredentials';
import { useAuth } from '../auth/AuthContext';
import i18n from '../i18n';
import type { AdminProviderDetail, Credential, Payment, Service, User } from '../types/api';
import { AdminAccountPage, AdminCredentialsPage, AdminPaymentsPage, AdminProvidersPage, AdminServicesPage, PageHeader } from './AdminPages';
import { DashboardPage } from './DashboardPage';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/client')>(),
  apiRequest: vi.fn(),
}));
vi.mock('../api/provider', () => ({ providerApi: {
  listProfiles: vi.fn(),
  listAdminProfiles: vi.fn(),
  getAdminProfile: vi.fn(),
  listAdminServices: vi.fn(),
  listCategories: vi.fn(),
  deactivateService: vi.fn(),
} }));
vi.mock('../api/adminCredentials', () => ({
  adminCredentialsApi: { credentials: vi.fn() },
  credentialFilename: vi.fn(),
}));
vi.mock('../api/adminVerifications', async () => { const actual = await vi.importActual<typeof import('../api/adminVerifications')>('../api/adminVerifications'); return { ...actual, adminVerificationsApi: { ...actual.adminVerificationsApi, selectForProvider: vi.fn(async () => ({ submissionId: null })) } }; });
vi.mock('../api/payments', () => ({ paymentsApi: {
  list: vi.fn(), all: vi.fn(), adminFinancialSummary: vi.fn(), adminFinancialTrend: vi.fn(),
} }));
vi.mock('../api/bookings', () => ({ bookingsApi: { adminTrend: vi.fn() } }));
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

const provider: AdminProviderDetail = {
  id: '22222222-2222-4222-8222-222222222222', userId: 'user-1', businessName: 'Bright Sparks', profileDescription: null, experienceYears: 7,
  verificationStatus: 'verified', ratingAverage: 4.5, ratingCount: 12, profileImageUrl: null,
  ownerDisplayName: 'Pat Provider', ownerEmail: 'pat@example.com', accountStatus: 'active', hasProviderRole: true,
  operationalStatus: 'active',
  createdAt: '2026-01-15T10:00:00Z', updatedAt: '2026-01-15T10:00:00Z',
} as AdminProviderDetail;

const service: Service = {
  id: 'service-1', providerId: '22222222-2222-4222-8222-222222222222', categoryId: 'category-1', title: 'Wiring check', description: 'Full home wiring check.',
  priceMinor: 12500, currency: 'USD', skills: ['wiring'], status: 'active',
  createdAt: '2026-01-15T10:00:00Z', updatedAt: '2026-01-15T10:00:00Z',
};

const credential: Credential = {
  id: 'credential-1', providerId: '22222222-2222-4222-8222-222222222222', categoryId: null, credentialTypeCode: 'trade_licence', credentialName: 'Electrical licence',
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
  vi.mocked(apiRequest).mockImplementation(async path => {
    if (path !== '/admin/analytics/overview') throw new Error(`Unexpected API request: ${path}`);
    return { totalProviders: 8, verifiedProviders: 2, pendingVerifications: 3 } as never;
  });
  vi.mocked(useAuth).mockReturnValue({ isLoading: false, isAuthenticated: true, user: adminUser } as ReturnType<typeof useAuth>);
  vi.mocked(providerApi.listProfiles).mockResolvedValue({ providers: [provider], pagination: page(1) } as never);
  vi.mocked(providerApi.listAdminProfiles).mockResolvedValue({ providers: [provider], pagination: page(1) });
  vi.mocked(providerApi.getAdminProfile).mockResolvedValue({ provider });
  vi.mocked(providerApi.listAdminServices).mockResolvedValue({ services: [service], pagination: page(1) });
  vi.mocked(providerApi.listCategories).mockResolvedValue({ categories: [], pagination: page(0) });
  vi.mocked(adminCredentialsApi.credentials).mockResolvedValue({ credentials: [credential], pagination: page(1) });
  vi.mocked(paymentsApi.list).mockResolvedValue({ payments: [payment], pagination: page(1) });
  vi.mocked(paymentsApi.all).mockResolvedValue([payment]);
  const period = { days: 30 as const, startAt: '2026-01-01T00:00:00Z', endAtExclusive: '2026-01-31T00:00:00Z' };
  vi.mocked(paymentsApi.adminFinancialSummary).mockResolvedValue({
    currency: 'USD', period, succeededAmountMinor: '12500', succeededCount: 1,
    statusCounts: { pending: 0, authorized: 0, succeeded: 1, failed: 0, refunded: 0, cancelled: 0 },
  });
  vi.mocked(paymentsApi.adminFinancialTrend).mockResolvedValue({ currency: 'USD', period, trend: [{ date: '2026-01-16', succeededAmountMinor: '12500' }] });
  vi.mocked(bookingsApi.adminTrend).mockResolvedValue({ period, trend: [{ date: '2026-01-16', count: 1 }] });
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
    expect(await screen.findByText('Bright Sparks')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Service Providers' })).toBeInTheDocument();
    expect(screen.getByText('1 provider records match the current filters.')).toBeInTheDocument();
    expect(screen.getByText('Pat Provider')).toBeInTheDocument();
    expect(screen.getByText('verified', { selector: '.status-chip' })).toHaveClass('status-chip', 'verified');
    expect(screen.getByText('15 Jan 2026')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Verification status' })).toHaveValue('');
    expect(screen.getByRole('link', { name: 'View details' })).toHaveAttribute('href', '/admin/providers/22222222-2222-4222-8222-222222222222');
    expect(screen.getByRole('link', { name: 'Credentials' })).toHaveAttribute('href', '/admin/credentials?providerId=22222222-2222-4222-8222-222222222222');
  });

  it('shows provider records in Turkish and keeps the filter values', async () => {
    await i18n.changeLanguage('tr');
    mount(<AdminProvidersPage />);
    expect(await screen.findByText('Bright Sparks')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hizmet Verenler' })).toBeInTheDocument();
    expect(screen.getByText('1 hizmet veren kaydı geçerli filtrelerle eşleşiyor.')).toBeInTheDocument();
    expect(screen.getByText('doğrulandı', { selector: '.status-chip' })).toHaveClass('status-chip', 'verified');
    expect(screen.getByText('15 Oca 2026')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'doğrulandı' })).toHaveValue('verified');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Doğrulama durumu' }), 'pending');
    expect(providerApi.listAdminProfiles).toHaveBeenLastCalledWith(expect.objectContaining({ verificationStatus: 'pending' }));
  });

  it('keeps the chosen filter when the language changes without requesting again', async () => {
    mount(<AdminProvidersPage />);
    expect(await screen.findByText('Bright Sparks')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Verification status' }), 'pending');
    await waitFor(() => expect(providerApi.listAdminProfiles).toHaveBeenLastCalledWith(expect.objectContaining({ verificationStatus: 'pending' })));
    const requestsBefore = vi.mocked(providerApi.listAdminProfiles).mock.calls.length;
    await switchTo('tr');
    expect(screen.getByRole('combobox', { name: 'Doğrulama durumu' })).toHaveValue('pending');
    expect(providerApi.listAdminProfiles).toHaveBeenCalledTimes(requestsBefore);
  });

  it('updates a visible error when the language changes without requesting again', async () => {
    vi.mocked(providerApi.listAdminProfiles).mockRejectedValue(serverError());
    mount(<AdminProvidersPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('An unexpected error occurred.');
    await switchTo('tr');
    expect(screen.getByRole('alert')).toHaveTextContent('Beklenmeyen bir hata oluştu.');
    expect(providerApi.listAdminProfiles).toHaveBeenCalledTimes(1);
  });

  it('updates the empty message when the language changes without requesting again', async () => {
    vi.mocked(providerApi.listAdminProfiles).mockResolvedValue({ providers: [], pagination: page(0) });
    mount(<AdminProvidersPage />);
    expect(await screen.findByText('No records match the current filter.')).toBeInTheDocument();
    await switchTo('tr');
    expect(screen.getByText('Geçerli filtreyle eşleşen kayıt yok.')).toBeInTheDocument();
    expect(providerApi.listAdminProfiles).toHaveBeenCalledTimes(1);
  });
});

describe('admin services page', () => {
  it('labels the status tabs and summary in both languages', async () => {
    mount(<AdminServicesPage />);
    expect(await screen.findByText('Wiring check')).toBeInTheDocument();
    const statusFilter = screen.getByRole('combobox', { name: 'Service status' });
    expect(within(statusFilter).getAllByRole('option').map((option) => option.textContent)).toEqual(['active', 'draft', 'inactive', 'archived']);
    expect(screen.getByText('1 active service records match the current filters.')).toBeInTheDocument();
    await switchTo('tr');
    const trFilter = screen.getByRole('combobox', { name: 'Hizmet durumu' });
    expect(within(trFilter).getAllByRole('option').map((option) => option.textContent)).toEqual(['aktif', 'taslak', 'pasif', 'arşivlenmiş']);
    expect(screen.getByText('1 aktif hizmet kaydı geçerli filtrelerle eşleşiyor.')).toBeInTheDocument();
    expect(screen.getByText('Fiyat')).toBeInTheDocument();
    await userEvent.selectOptions(trFilter, 'draft');
    expect(providerApi.listAdminServices).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'draft' }));
  });
});

describe('admin credentials page', () => {
  it('asks for a provider before loading credentials', async () => {
    mount(<AdminCredentialsPage />);
    expect(screen.getByText('Please select a provider from the provider list.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to provider list' })).toHaveAttribute('href', '/admin/providers');
    await switchTo('tr');
    expect(screen.getByText('Lütfen hizmet veren listesinden bir hizmet veren seçin.')).toBeInTheDocument();
    expect(adminCredentialsApi.credentials).not.toHaveBeenCalled();
  });

  it('switches known credential type labels and keeps unknown codes and user text', async () => {
    vi.mocked(adminCredentialsApi.credentials).mockResolvedValue({ pagination: page(1), credentials: [
      { ...credential, id: 'known', credentialTypeCode: 'professional_licence', credentialName: null, issuer: 'Ankara Chamber' },
      { ...credential, id: 'unknown', credentialTypeCode: 'special_permit_x', credentialName: 'My own certificate', issuer: null },
    ] } as never);
    mount(<AdminCredentialsPage />, '/admin/credentials?providerId=22222222-2222-4222-8222-222222222222');
    expect((await screen.findAllByText('Professional licence')).length).toBeGreaterThan(0);
    expect(screen.getByText('special permit x')).toBeInTheDocument();

    await switchTo('tr');

    expect(screen.getAllByText('Lisans').length).toBeGreaterThan(0);
    expect(screen.queryByText('Professional licence')).not.toBeInTheDocument();
    expect(screen.getByText('special permit x')).toBeInTheDocument();
    expect(screen.getByText('My own certificate')).toBeInTheDocument();
    expect(screen.getByText('Ankara Chamber')).toBeInTheDocument();
    expect(adminCredentialsApi.credentials).toHaveBeenCalledTimes(1);
  });

  it('shows credential records for the selected provider in Turkish', async () => {
    await i18n.changeLanguage('tr');
    mount(<Routes><Route path="/admin/credentials" element={<AdminCredentialsPage />} /></Routes>, '/admin/credentials?providerId=22222222-2222-4222-8222-222222222222');
    expect(await screen.findByText('Electrical licence')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Bright Sparks' })).toBeInTheDocument();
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
    expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveValue('USD');
    const amount = await screen.findByText('Succeeded Payment Amount');
    expect(amount.parentElement).toHaveTextContent('125.00');
    expect(screen.getByText('Succeeded Payments').parentElement).toHaveTextContent('1');
    expect(screen.getByText('No external reference')).toBeInTheDocument();
    expect(screen.getByText('Paid 16 Jan 2026')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('succeeded', { selector: '.status-chip' })).toHaveClass('completed');
    expect(screen.getByRole('option', { name: 'refunded' })).toHaveValue('refunded');
  });

  it('shows payment records in Turkish with raw status values unchanged', async () => {
    await i18n.changeLanguage('tr');
    mount(<AdminPaymentsPage />);
    expect(await screen.findByText('Workshop AI Deneme')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ödeme Kayıtları' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Para birimi' })).toHaveValue('USD');
    const amount = await screen.findByText('Başarılı Ödeme Tutarı');
    expect(amount.parentElement).toHaveTextContent('125,00');
    expect(screen.getByText('Başarılı Ödemeler').parentElement).toHaveTextContent('1');
    expect(screen.getByText('Ödeme: 16 Oca 2026')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('başarılı', { selector: '.status-chip' })).toHaveClass('completed');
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
  it('shows the current overview and verification statistics in English', async () => {
    mount(<DashboardPage role="admin" />);
    expect(screen.getByRole('heading', { name: 'Welcome back, Ada Admin' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Loading current records…');
    expect(await screen.findByRole('img', { name: '25% of providers are verified' })).toBeInTheDocument();
    expect(screen.getByText('Total Providers').parentElement).toHaveTextContent('8');
    expect(screen.getByText('Verified Providers').parentElement).toHaveTextContent('2');
    expect(screen.getByRole('heading', { name: 'Pending Verifications' }).closest('section')).toHaveTextContent('3');
    const overview = screen.getByRole('region', { name: 'Platform overview' });
    expect(within(overview).getByRole('link', { name: /Visible Providers/ })).toHaveAttribute('href', '/admin/providers');
    expect(within(overview).getByRole('link', { name: /Payment Records/ })).toHaveTextContent('1');
    expect(screen.getByRole('link', { name: 'Provider credentials' })).toHaveAttribute('href', '/admin/credentials');
    expect(screen.getByRole('link', { name: 'Payment records' })).toHaveAttribute('href', '/admin/payments');
    expect(apiRequest).toHaveBeenCalledWith('/admin/analytics/overview', { signal: expect.any(AbortSignal) });
  });

  it('shows the current overview and verification statistics in Turkish', async () => {
    await i18n.changeLanguage('tr');
    mount(<DashboardPage role="admin" />);
    expect(screen.getByRole('heading', { name: 'Tekrar hoş geldiniz, Ada Admin' })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'Hizmet verenlerin %25 kadarı doğrulandı' })).toBeInTheDocument();
    expect(screen.getByText('Toplam Hizmet Veren').parentElement).toHaveTextContent('8');
    expect(screen.getByText('Doğrulanmış Hizmet Veren').parentElement).toHaveTextContent('2');
    const overview = screen.getByRole('region', { name: 'Platforma genel bakış' });
    expect(within(overview).getByRole('link', { name: /Görünür Hizmet Verenler/ })).toHaveAttribute('href', '/admin/providers');
    expect(within(overview).getByRole('link', { name: /Ödeme Kayıtları/ })).toHaveTextContent('1');
    expect(screen.getByRole('heading', { name: 'Bekleyen Doğrulamalar' }).closest('section')).toHaveTextContent('3');
    expect(screen.getByRole('link', { name: i18n.t('admin.dashboard.shortcuts.payments') })).toHaveAttribute('href', '/admin/payments');
  });

  it('translates a summary error without refetching or hiding successful verification statistics', async () => {
    vi.mocked(providerApi.listProfiles).mockRejectedValue(serverError());
    mount(<DashboardPage role="admin" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('An unexpected error occurred.');
    expect(await screen.findByRole('img', { name: '25% of providers are verified' })).toBeInTheDocument();
    await switchTo('tr');
    expect(screen.getByRole('alert')).toHaveTextContent('Beklenmeyen bir hata oluştu.');
    expect(screen.getByRole('img', { name: 'Hizmet verenlerin %25 kadarı doğrulandı' })).toBeInTheDocument();
    expect(providerApi.listProfiles).toHaveBeenCalledTimes(1);
    expect(paymentsApi.list).toHaveBeenCalledTimes(1);
    expect(apiRequest).toHaveBeenCalledTimes(1);
  });

  it('translates an analytics error without replacing failed statistics with zero or refetching', async () => {
    vi.mocked(apiRequest).mockRejectedValue(serverError());
    mount(<DashboardPage role="admin" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('An unexpected error occurred.');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pending Verifications' }).closest('section')).toHaveTextContent('—');
    await switchTo('tr');
    expect(screen.getByRole('alert')).toHaveTextContent('Beklenmeyen bir hata oluştu.');
    expect(apiRequest).toHaveBeenCalledTimes(1);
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
    expect(adminCredentialsApi.credentials).not.toHaveBeenCalled();
  });
});


describe('admin page header', () => {
  it('supports optional copy and keeps header actions available to shared pages', async () => {
    const action = vi.fn();
    const view = render(<PageHeader eyebrow="Admin workspace" title="Report" actions={<button onClick={action}>Export report</button>} />);
    expect(screen.getByRole('heading', { name: 'Report', level: 1 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Export report' }));
    expect(action).toHaveBeenCalledTimes(1);
    view.rerender(<PageHeader eyebrow="Admin workspace" title="Credentials" copy="Review provider materials" />);
    expect(screen.getByText('Review provider materials')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export report' })).not.toBeInTheDocument();
  });
});
