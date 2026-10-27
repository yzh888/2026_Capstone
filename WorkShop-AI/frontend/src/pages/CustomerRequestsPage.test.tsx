import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthContext';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { serviceRequestsApi } from '../api/serviceRequests';
import i18n from '../i18n';
import { CustomerRequestsPage } from './CustomerRequestsPage';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/categories', () => ({ categoriesApi: { list: vi.fn() } }));
vi.mock('../api/locations', () => ({ locationsApi: { list: vi.fn() } }));
vi.mock('../api/serviceRequests', () => ({ serviceRequestsApi: { list: vi.fn() } }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  vi.mocked(categoriesApi.list).mockResolvedValue({ categories: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } });
  vi.mocked(locationsApi.list).mockResolvedValue({ locations: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } });
  vi.mocked(serviceRequestsApi.list).mockResolvedValue({ serviceRequests: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } });
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

it('excludes booked requests from Requests and preserves that exclusion when filtering by status', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={['/customer/requests']}><CustomerRequestsPage /></MemoryRouter>);

  await waitFor(() => expect(serviceRequestsApi.list).toHaveBeenCalledWith(1, 10, 'open', 'booked'));
  await user.click(screen.getByRole('button', { name: 'Quoted' }));
  await waitFor(() => expect(serviceRequestsApi.list).toHaveBeenLastCalledWith(1, 10, 'quoted', 'booked'));
  expect(screen.getByRole('button', { name: 'Quoted' })).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'No requests match this status' })).toBeInTheDocument();
});

it('shows request statuses and the empty state in Turkish', async () => {
  await i18n.changeLanguage('tr');
  render(<MemoryRouter initialEntries={['/customer/requests']}><CustomerRequestsPage /></MemoryRouter>);

  expect(await screen.findByRole('heading', { name: 'Bu durumla eşleşen talep yok' })).toBeInTheDocument();
  expect(screen.getByRole('navigation', { name: 'Hizmet taleplerini filtrele' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Teklif verilen' })).toBeInTheDocument();
  expect(screen.getByText('Taleplerinizi görmek için başka bir durum seçin.')).toBeInTheDocument();
});

it('shows request category names in the newly selected language', async () => {
  vi.mocked(categoriesApi.list).mockResolvedValue({
    categories: [{ id: 'category-1', parentId: null, name: 'Cleaning', slug: 'cleaning', isActive: true }],
    pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
  });
  vi.mocked(serviceRequestsApi.list).mockResolvedValue({
    serviceRequests: [{
      id: 'request-1', categoryId: 'category-1', locationId: 'location-1', rawQuery: 'Deep clean my flat', description: null,
      budgetMinMinor: null, budgetMaxMinor: null, currency: 'TRY', preferredStartAt: null, preferredEndAt: null,
      urgency: 'normal', status: 'open', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    }],
    pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
  });
  render(<MemoryRouter initialEntries={['/customer/requests']}><CustomerRequestsPage /></MemoryRouter>);

  expect(await screen.findByText('Cleaning')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Temizlik')).toBeInTheDocument();
  expect(screen.queryByText('Cleaning')).not.toBeInTheDocument();
  expect(categoriesApi.list).toHaveBeenCalledTimes(1);
});
