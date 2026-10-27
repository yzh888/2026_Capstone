import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthContext';
import { userApi } from '../api/user';
import { serviceRequestsApi } from '../api/serviceRequests';
import { ProviderRequestDetailPage } from './ProviderRequestDetailPage';
import { ProfilePage } from './ProfilePage';
import { CustomerRequestsPage } from './CustomerRequestsPage';
import type { User } from '../types/api';
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/user', () => ({ userApi: { getProfile: vi.fn() } }));
vi.mock('../api/serviceRequests', () => ({ serviceRequestsApi: { list: vi.fn(), get: vi.fn(), listQuotes: vi.fn() } }));
vi.mock('../api/categories', () => ({ categoriesApi: { list: vi.fn(async () => ({ categories: [] })) } }));
vi.mock('../api/locations', () => ({ locationsApi: { list: vi.fn(async () => ({ locations: [] })) } }));
vi.mock('./EditProviderProfilePage', () => ({ EditProviderProfilePage: () => <p>Provider account editor</p> }));
vi.mock('./ProviderServicesPage', () => ({ ProviderServicesPage: () => <p>Provider services section</p> }));
vi.mock('./ProviderAvailabilityPage', () => ({ ProviderAvailabilityPage: () => <p>Provider working hours section</p> }));
const user: User = { id: 'dual', roles: ['customer', 'provider'], displayName: 'Dual account', email: 'test@example.test', phone: null, accountStatus: 'active', createdAt: '2026-09-01T00:00:00Z', updatedAt: '' };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useAuth).mockReturnValue({ user, updateUser: vi.fn() } as unknown as ReturnType<typeof useAuth>);
  vi.mocked(userApi.getProfile).mockResolvedValue({ user });
});
afterEach(cleanup);
it('shows personal account details in the customer workspace for a dual-role user', async () => {
  render(<ProfilePage workspace="customer" />);
  await screen.findByText('Customer account');
  expect(screen.getByRole('heading', { name: 'Personal information' })).toBeInTheDocument();
  expect(screen.queryByText('Provider account editor')).not.toBeInTheDocument();
});
it('shows the provider editor only in the provider workspace', () => {
  render(<MemoryRouter><ProfilePage workspace="provider" /></MemoryRouter>);
  expect(screen.getByText('Provider account editor')).toBeInTheDocument();
  expect(userApi.getProfile).not.toHaveBeenCalled();
});
it('switches account sections when the tour navigates between hashes without remounting the page', () => {
  function Navigation() {
    const navigate = useNavigate();
    return <><button onClick={() => navigate('/provider/account#services')}>Tour services</button><button onClick={() => navigate('/provider/account#availability')}>Tour hours</button></>;
  }
  render(<MemoryRouter initialEntries={['/provider/account#profile']}><Navigation /><ProfilePage workspace="provider" /></MemoryRouter>);
  expect(screen.getByText('Provider account editor')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Tour services' }));
  expect(screen.getByText('Provider services section')).toBeInTheDocument();
  expect(screen.queryByText('Provider account editor')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Tour hours' }));
  expect(screen.getByText('Provider working hours section')).toBeInTheDocument();
  expect(screen.queryByText('Provider services section')).not.toBeInTheDocument();
});
it('does not call the ambiguous list API or present discovery results as the customers own requests', () => {
  render(<MemoryRouter><CustomerRequestsPage /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'Your request list is not available yet' })).toBeInTheDocument();
  expect(serviceRequestsApi.list).not.toHaveBeenCalled();
  expect(screen.queryByText('No quote requests yet')).not.toBeInTheDocument();
});

it('does not expose a customer-owned request in the provider workspace', async () => {
  vi.mocked(serviceRequestsApi.get).mockResolvedValue({ serviceRequest: { id: 'r1', customerId: 'dual' } } as Awaited<ReturnType<typeof serviceRequestsApi.get>>);
  vi.mocked(serviceRequestsApi.listQuotes).mockResolvedValue({ quotes: [], pagination: { page: 1, limit: 1, total: 0, totalPages: 0 } });
  render(<MemoryRouter initialEntries={['/provider/requests/r1']}><Routes><Route path="/provider/requests/:id" element={<ProviderRequestDetailPage />} /></Routes></MemoryRouter>);
  await screen.findByRole('heading', { name: 'Request unavailable' });
  expect(screen.queryByRole('link', { name: 'Switch to Customer and view request' })).not.toBeInTheDocument();
  expect(screen.queryByText('Your quote')).not.toBeInTheDocument();
});
