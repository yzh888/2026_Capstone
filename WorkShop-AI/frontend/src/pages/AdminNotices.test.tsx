import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { adminCredentialsApi } from '../api/adminCredentials';
import { adminCustomerApi } from '../api/adminCustomer';
import { ApiError } from '../api/client';
import { providerApi } from '../api/provider';
import i18n from '../i18n';
import type { AdminProviderDetail, Service } from '../types/api';
import { AdminCredentialsPage, AdminCustomersPage, AdminServiceDetailPage } from './AdminPages';
import { useAuth } from '../auth/AuthContext';
import { adminVerificationsApi } from '../api/adminVerifications';

vi.mock('../api/adminCustomer', () => ({ adminCustomerApi: { list: vi.fn(), get: vi.fn(), updateStatus: vi.fn() } }));
vi.mock('../api/adminCredentials', () => ({ adminCredentialsApi: { credentials: vi.fn() }, credentialFilename: vi.fn() }));
vi.mock('../api/provider', () => ({
  providerApi: {
    getAdminProfile: vi.fn(), getService: vi.fn(), listCategories: vi.fn(), updateService: vi.fn(), deactivateService: vi.fn(),
  }
}));
vi.mock('../auth/AuthContext', () => ({
  useAuth: vi.fn(),
}));
vi.mock('../api/adminVerifications', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../api/adminVerifications')>();

  return {
    ...actual,
    adminVerificationsApi: {
      ...actual.adminVerificationsApi,
      selectForProvider: vi.fn(),
      detail: vi.fn(),
      decide: vi.fn(),
    },
  };
});

const providerId = '22222222-2222-4222-8222-222222222222'
const service: Service = {
  id: 'service-1', providerId, categoryId: 'category-1', title: 'Wiring check', description: 'Full home wiring check.',
  priceMinor: 12500, currency: 'USD', skills: ['wiring'], status: 'active',
  createdAt: '2026-01-15T10:00:00Z', updatedAt: '2026-01-15T10:00:00Z',
};
const page = { page: 1, limit: 20, total: 0, totalPages: 0 };
const notFound = () => new ApiError('Not found', 404, 'NOT_FOUND', undefined);
const forbidden = () => new ApiError('Forbidden', 403, 'FORBIDDEN', undefined);

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.mocked(providerApi.getService).mockResolvedValue({ service });
  vi.mocked(providerApi.listCategories).mockResolvedValue({ categories: [], pagination: page });
  vi.mocked(providerApi.getAdminProfile).mockResolvedValue({
    provider: {
      id: providerId,
      businessName: 'Bright Sparks',
    } as AdminProviderDetail,
  });
  vi.mocked(useAuth).mockReturnValue({
    user: {
      id: 'admin-user',
      roles: ['admin'],
      displayName: 'Ada Admin',
    },
    isLoading: false,
    isAuthenticated: true,
    signOut: vi.fn(),
  } as unknown as ReturnType<typeof useAuth>);

  vi.mocked(
    adminVerificationsApi.selectForProvider,
  ).mockResolvedValue({
    submissionId: null,
  });
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  await i18n.changeLanguage('en');
});

function mountCredentials() {
  return render(
    <MemoryRouter
      initialEntries={[
        `/admin/credentials?providerId=${providerId}`,
      ]}
    >
      <AdminCredentialsPage />
    </MemoryRouter>,
  );
}

function mountServiceDetail() {
  return render(<MemoryRouter initialEntries={['/admin/services/service-1']}><Routes><Route path="/admin/services/:serviceId" element={<AdminServiceDetailPage />} /></Routes></MemoryRouter>);
}

it('shows an admin loading error in the language selected after the request failed', async () => {
  vi.mocked(adminCustomerApi.list).mockRejectedValue(new ApiError('You do not have permission to perform this action.', 403, 'FORBIDDEN', undefined));
  render(<MemoryRouter initialEntries={['/admin/customers']}><AdminCustomersPage /></MemoryRouter>);
  expect(await screen.findByText('You do not have permission to perform this action.')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByText('Bu işlemi yapma yetkiniz yok.')).toBeInTheDocument();
  expect(adminCustomerApi.list).toHaveBeenCalledTimes(1);
});

it('translates profile and credential-record 404 errors again after a language switch', async () => {
  vi.mocked(providerApi.getAdminProfile).mockRejectedValue(notFound());
  vi.mocked(adminCredentialsApi.credentials).mockRejectedValue(notFound());
  mountCredentials();
  expect(await screen.findByText('Verification application not found.')).toBeInTheDocument();
  expect(await screen.findByText('Credential records were not found or are unavailable through this endpoint.')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByText('Doğrulama başvurusu bulunamadı.')).toBeInTheDocument();
  expect(screen.getByText('Belge kayıtları bulunamadı veya bu uç nokta üzerinden kullanılamıyor.')).toBeInTheDocument();
  expect(providerApi.getAdminProfile).toHaveBeenCalledTimes(1);
  expect(adminCredentialsApi.credentials).toHaveBeenCalledTimes(1);
  expect(adminVerificationsApi.selectForProvider).toHaveBeenCalledTimes(1);
  expect(adminVerificationsApi.detail).not.toHaveBeenCalled();
  expect(adminVerificationsApi.decide).not.toHaveBeenCalled();
});

it('shows review and credential-record 403 errors in Turkish', async () => {
  await i18n.changeLanguage('tr');
  vi.mocked(providerApi.getAdminProfile).mockRejectedValue(forbidden());
  vi.mocked(adminCredentialsApi.credentials).mockRejectedValue(forbidden());
  mountCredentials();
  expect(await screen.findByText('Doğrulama başvurularını inceleme yetkiniz yok.')).toBeInTheDocument();
  expect(await screen.findByText('Belge kayıtlarını görüntüleme izniniz yok.')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('en'));

  expect(screen.getByText('You do not have permission to review verification applications.')).toBeInTheDocument();
  expect(screen.getByText('You do not have permission to view credential records.')).toBeInTheDocument();
  expect(providerApi.getAdminProfile).toHaveBeenCalledTimes(1);
  expect(adminCredentialsApi.credentials).toHaveBeenCalledTimes(1);
  expect(adminVerificationsApi.selectForProvider).toHaveBeenCalledTimes(1);
  expect(adminVerificationsApi.detail).not.toHaveBeenCalled();
  expect(adminVerificationsApi.decide).not.toHaveBeenCalled();
});

it('translates the status inside a success notice and does not repeat a pending change', async () => {
  let finish!: (value: { service: Service }) => void;
  vi.mocked(providerApi.deactivateService).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  mountServiceDetail();
  await userEvent.click(await screen.findByRole('button', { name: 'Deactivate' }));
  expect(screen.getByRole('button', { name: 'Deactivating…' })).toBeDisabled();

  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByRole('button', { name: 'Devre dışı bırakılıyor…' })).toBeDisabled();
  await act(async () => finish({ service: { ...service, status: 'inactive' } }));

  expect(screen.getByText('Hizmet durumu pasif olarak değiştirildi.')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('en'));
  expect(screen.getByText('Service status changed to inactive.')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Hizmet durumu pasif olarak değiştirildi.')).toBeInTheDocument();
  expect(screen.queryByText(/inactive/)).not.toBeInTheDocument();
  expect(providerApi.deactivateService).toHaveBeenCalledTimes(1);
  expect(providerApi.getService).toHaveBeenCalledTimes(1);
});

it('translates an error nested inside a conflict notice', async () => {
  vi.mocked(providerApi.deactivateService).mockRejectedValue(new ApiError('Service changed.', 409, 'CONFLICT', undefined));
  mountServiceDetail();
  await userEvent.click(await screen.findByRole('button', { name: 'Deactivate' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Service changed. The latest service details are being loaded.');

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByRole('alert')).toHaveTextContent(/En güncel hizmet ayrıntıları yükleniyor\.$/);
  expect(screen.getByRole('alert')).not.toHaveTextContent('Service changed.');
  expect(providerApi.deactivateService).toHaveBeenCalledTimes(1);
});
