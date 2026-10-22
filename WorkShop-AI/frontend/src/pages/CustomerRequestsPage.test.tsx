import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthContext';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { serviceRequestsApi } from '../api/serviceRequests';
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

afterEach(cleanup);

it('excludes booked requests from Requests and preserves that exclusion when filtering by status', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={['/customer/requests']}><CustomerRequestsPage /></MemoryRouter>);

  await waitFor(() => expect(serviceRequestsApi.list).toHaveBeenCalledWith(1, 10, undefined, 'booked'));
  await user.selectOptions(screen.getByLabelText('Status'), 'quoted');
  await waitFor(() => expect(serviceRequestsApi.list).toHaveBeenLastCalledWith(1, 10, 'quoted', 'booked'));
  expect(screen.getByRole('option', { name: 'Quoted' })).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'No requests match this status' })).toBeInTheDocument();
});
