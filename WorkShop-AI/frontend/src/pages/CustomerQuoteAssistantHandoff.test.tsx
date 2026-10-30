import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import i18n from '../i18n';
import { CustomerRequestDetailPage } from './CustomerRequestDetailPage';

const f = vi.hoisted(() => ({
  enabled: true,
  request: { id: 'request-1', customerId: 'customer-1', categoryId: 'category-1', locationId: 'location-1',
    providerId: 'provider-1', rawQuery: 'Synthetic tap repair', description: null, budgetMinMinor: null,
    budgetMaxMinor: null, currency: 'TRY', preferredStartAt: null, preferredEndAt: null, urgency: 'normal',
    status: 'open', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
  quote: { id: 'quote-1', serviceRequestId: 'request-1', providerId: 'provider-1', serviceId: 'service-1',
    amountMinor: 30000, currency: 'TRY', message: 'Synthetic quote', proposedStartAt: null,
    proposedEndAt: null, status: 'pending', expiresAt: '2099-01-01T00:00:00Z',
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
}));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'customer-1', roles: ['customer'] } }) }));
vi.mock('../hooks/usePricingCapability', () => ({ usePricingCapability: () => f.enabled ?
  { enabled: true, response_version: 'pricing-product-v2', environment: 'synthetic_development_only' } : null }));
vi.mock('../api/serviceRequests', () => ({ serviceRequestsApi: {
  get: vi.fn(async () => ({ serviceRequest: f.request })),
  listQuotes: vi.fn(async () => ({ quotes: [f.quote], pagination: { page: 1, total: 1, totalPages: 1 } })),
} }));
vi.mock('../api/categories', () => ({ categoriesApi: { list: vi.fn(async () => ({ categories: [] })) } }));
vi.mock('../api/locations', () => ({ locationsApi: { list: vi.fn(async () => ({ locations: [] })) } }));
vi.mock('../api/provider', () => ({ providerApi: { getPublic: vi.fn(async () => ({ provider: {
  id: 'provider-1', businessName: 'Synthetic provider', verificationStatus: 'unverified',
} })) } }));

function Destination() { const location = useLocation(); return <pre data-testid="handoff">{JSON.stringify(location.state)}</pre>; }
function mount() { render(<MemoryRouter initialEntries={['/customer/requests/request-1']}><Routes>
  <Route path="/customer/requests/:id" element={<CustomerRequestDetailPage />} />
  <Route path="/customer/assistant" element={<Destination />} />
  <Route path="/customer/search" element={<p>Ordinary search without AI handoff</p>} />
</Routes></MemoryRouter>); }
beforeEach(async () => { f.enabled = true; await i18n.changeLanguage('en'); });
afterEach(cleanup);

it('routes the real Customer quote link to Assistant with its quote and location exactly once', async () => {
  mount();
  const link = await screen.findByRole('link', { name: 'Compare with provider-listed prices' });
  expect(link).toHaveAttribute('href', '/customer/assistant');
  fireEvent.click(link);
  const state = JSON.parse((await screen.findByTestId('handoff')).textContent!);
  expect(state.pricingSelection).toEqual({ quote_id: 'quote-1' });
  expect(state.pricingContext).toEqual({ category_id: 'category-1', location: { location_id: 'location-1', precision: 'area_centre' } });
  expect(screen.queryByText('Ordinary search without AI handoff')).not.toBeInTheDocument();
});

it('keeps the quote comparison link hidden when Pricing is unavailable', async () => {
  f.enabled = false; mount(); await screen.findByRole('heading', { name: 'Synthetic tap repair' });
  expect(screen.queryByRole('link', { name: 'Compare with provider-listed prices' })).not.toBeInTheDocument();
});
