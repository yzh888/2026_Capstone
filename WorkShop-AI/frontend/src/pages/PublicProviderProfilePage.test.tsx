import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PublicProviderProfilePage } from './PublicProviderProfilePage';

vi.mock('../api/provider', () => ({ providerApi: {
  getPublic: vi.fn(async () => ({ provider: { id: 'provider-42', businessName: 'Test Provider', ratingCount: 0 } })),
  listServices: vi.fn(async () => ({ services: [] })),
  listAvailability: vi.fn(async () => ({ availability: [] })),
  listServiceAreas: vi.fn(async () => ({ serviceAreas: [] })),
  listLocations: vi.fn(async () => ({ locations: [] })),
  listCredentials: vi.fn(async () => ({ credentials: [] })),
  listPortfolio: vi.fn(async () => ({ items: [] })),
  listReviews: vi.fn(async () => ({ reviews: [] })),
} }));

afterEach(cleanup);

function Destination() {
  const location = useLocation();
  return <p>{location.pathname}{location.search}</p>;
}

it('opens the selected provider in customer Messages without creating a conversation', async () => {
  render(<MemoryRouter initialEntries={['/providers/provider-42']}><Routes>
    <Route path="/providers/:id" element={<PublicProviderProfilePage />} />
    <Route path="/customer/messages/new" element={<Destination />} />
  </Routes></MemoryRouter>);
  await userEvent.click(await screen.findByRole('button', { name: 'Message' }));
  expect(screen.getByText('/customer/messages/new?providerId=provider-42')).toBeInTheDocument();
});
