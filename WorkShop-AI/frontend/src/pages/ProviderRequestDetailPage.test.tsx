import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { serviceRequestsApi } from '../api/serviceRequests';
import { supportApi } from '../api/support';
import { useAuth } from '../auth/AuthContext';
import i18n from '../i18n';
import type { ServiceRequest } from '../types/api';
import { ProviderRequestDetailPage } from './ProviderRequestDetailPage';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../components/messages/RequestConversations', () => ({ RequestConversations: () => null }));
vi.mock('../api/categories', () => ({ categoriesApi: { list: vi.fn() } }));
vi.mock('../api/locations', () => ({ locationsApi: { list: vi.fn() } }));
vi.mock('../api/serviceRequests', () => ({ serviceRequestsApi: { get: vi.fn(), listQuotes: vi.fn(), updateProviderResponse: vi.fn() } }));
vi.mock('../api/support', () => ({ supportApi: { providerActivityNotifications: vi.fn(), markNotificationRead: vi.fn() } }));

const request = {
  id: 'request-1', customerId: 'customer-1', providerId: 'provider-1', categoryId: null, locationId: null, rawQuery: 'Fix the kitchen sink',
  description: null, preferredStartAt: null, preferredEndAt: null, urgency: 'normal', status: 'open', providerResponseStatus: 'pending',
  providerResponseNote: null, createdAt: '2035-01-01T00:00:00Z', updatedAt: '2035-01-01T00:00:00Z',
} as unknown as ServiceRequest;

beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'provider-user', roles: ['provider'] } } as ReturnType<typeof useAuth>);
  vi.mocked(serviceRequestsApi.get).mockResolvedValue({ serviceRequest: request });
  vi.mocked(serviceRequestsApi.listQuotes).mockResolvedValue({ quotes: [], pagination: { page: 1, limit: 1, total: 0, totalPages: 0 } });
  vi.mocked(categoriesApi.list).mockResolvedValue({ categories: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } });
  vi.mocked(locationsApi.list).mockResolvedValue({ locations: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } });
  vi.mocked(supportApi.providerActivityNotifications).mockResolvedValue({ requests: [], bookings: [] });
});

afterEach(async () => {
  cleanup();
  vi.resetAllMocks();
  await i18n.changeLanguage('en');
});

function mount() {
  return render(<MemoryRouter initialEntries={['/provider/requests/request-1']}><Routes><Route path="/provider/requests/:id" element={<ProviderRequestDetailPage />} /></Routes></MemoryRouter>);
}

async function decline(reasonName: string, note?: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Decline request' }));
  await user.click(screen.getByRole('radio', { name: reasonName }));
  if (note) await user.type(screen.getByRole('textbox', { name: 'Other' }), note);
  await user.click(screen.getByRole('button', { name: 'Decline request' }));
}

it('keeps an Other reason exactly as typed, even when it matches a preset', async () => {
  vi.mocked(serviceRequestsApi.updateProviderResponse).mockImplementation(async (_id, payload) => ({
    serviceRequest: { ...request, status: 'closed', providerResponseStatus: 'declined', providerResponseReason: payload.reason ?? null, providerResponseNote: payload.note ?? null },
  }));
  mount();
  await decline('Other', 'Outside my service area');
  expect(serviceRequestsApi.updateProviderResponse).toHaveBeenCalledWith('request-1', { status: 'declined', reason: 'other', note: 'Outside my service area' });
  expect(await screen.findByText('Outside my service area')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByText('Outside my service area')).toBeInTheDocument();
  expect(screen.queryByText('Hizmet bölgemin dışında')).not.toBeInTheDocument();
  expect(serviceRequestsApi.updateProviderResponse).toHaveBeenCalledTimes(1);
});

it('sends a preset as a reason code and shows it in the reader language', async () => {
  await i18n.changeLanguage('tr');
  vi.mocked(serviceRequestsApi.updateProviderResponse).mockResolvedValue({ serviceRequest: { ...request, status: 'closed', providerResponseStatus: 'declined', providerResponseReason: 'service_area', providerResponseNote: 'Outside my service area' } });
  mount();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Talebi reddet' }));
  await user.click(screen.getByRole('radio', { name: 'Hizmet bölgemin dışında' }));
  await user.click(screen.getByRole('button', { name: 'Talebi reddet' }));
  expect(serviceRequestsApi.updateProviderResponse).toHaveBeenCalledWith('request-1', { status: 'declined', reason: 'service_area', note: 'Outside my service area' });
  expect(await screen.findByText('Hizmet bölgemin dışında')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('en'));
  expect(screen.getByText('Outside my service area')).toBeInTheDocument();
  expect(serviceRequestsApi.updateProviderResponse).toHaveBeenCalledTimes(1);
});
