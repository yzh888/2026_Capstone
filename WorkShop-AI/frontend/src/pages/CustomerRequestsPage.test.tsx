import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthContext';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { serviceRequestsApi } from '../api/serviceRequests';
import { CustomerRequestsPage } from './CustomerRequestsPage';
import i18n from '../i18n';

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

it('filters the complete request list by the existing backend status query', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={['/customer/requests']}><CustomerRequestsPage /></MemoryRouter>);

  await waitFor(() => expect(serviceRequestsApi.list).toHaveBeenCalledWith(1, 10, undefined));
  await user.selectOptions(screen.getByLabelText('Status'), 'quoted');
  await waitFor(() => expect(serviceRequestsApi.list).toHaveBeenLastCalledWith(1, 10, 'quoted'));
  expect(screen.getByRole('option', { name: 'Quoted' })).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'No requests match this status' })).toBeInTheDocument();
});

it('shows request statuses and the empty state in Turkish', async () => {
  await i18n.changeLanguage('tr');
  render(<MemoryRouter initialEntries={['/customer/requests']}><CustomerRequestsPage /></MemoryRouter>);

  expect(await screen.findByRole('heading', { name: 'Henüz teklif talebi yok' })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Teklif verildi' })).toBeInTheDocument();
  expect(screen.getByLabelText('Durum')).toBeInTheDocument();
});
