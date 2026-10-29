import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { providerApi } from '../api/provider';
import i18n from '../i18n';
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

vi.mock('../utils/currencies', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/currencies')>()),
  regionCurrency: () => 'AUD',
}));

vi.mock('../utils/timezone', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/timezone')>();
  return { ...actual, deviceTimezone: () => 'Europe/Istanbul' };
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

function Destination() {
  const location = useLocation();
  return <p>{location.pathname}{location.search}</p>;
}

function renderProfile() {
  return render(<MemoryRouter initialEntries={['/providers/provider-42']}><Routes>
    <Route path="/providers/:id" element={<PublicProviderProfilePage />} />
  </Routes></MemoryRouter>);
}

function service(id: string, priceMinor: number, currency: string) {
  return { id, providerId: 'provider-42', categoryId: 'category-1', title: `Service ${id}`, description: 'Repairs', priceMinor, currency, skills: [], status: 'active' };
}

it('never compares starting prices across currencies', async () => {
  vi.mocked(providerApi.listServices).mockResolvedValueOnce({ services: [
    service('s1', 500, 'JPY'),
    service('s2', 15000, 'AUD'),
    service('s3', 9000, 'AUD'),
  ] } as never);
  renderProfile();

  const starting = (await screen.findByText('Starting price')).closest('article')!;
  expect(starting).toHaveTextContent('A$90.00');
  expect(starting).not.toHaveTextContent('500');
});

it('uses the first listed currency when the viewer currency is not offered', async () => {
  vi.mocked(providerApi.listServices).mockResolvedValueOnce({ services: [
    service('s1', 25000, 'TRY'),
    service('s2', 100, 'USD'),
    service('s3', 18000, 'TRY'),
  ] } as never);
  renderProfile();

  const starting = (await screen.findByText('Starting price')).closest('article')!;
  expect(starting).toHaveTextContent('180.00');
  expect(starting).not.toHaveTextContent('1.00');
});

it('opens the selected provider in customer Messages without creating a conversation', async () => {
  render(<MemoryRouter initialEntries={['/providers/provider-42']}><Routes>
    <Route path="/providers/:id" element={<PublicProviderProfilePage />} />
    <Route path="/customer/messages/new" element={<Destination />} />
  </Routes></MemoryRouter>);
  await userEvent.click(await screen.findByRole('button', { name: 'Message' }));
  expect(screen.getByText('/customer/messages/new?providerId=provider-42')).toBeInTheDocument();
});

it('shows dated availability in provider and device time zones', async () => {
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Australia/Sydney', weekday: 'short',
  }).format(new Date());
  const dayOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(weekday);
  vi.mocked(providerApi.listAvailability).mockResolvedValueOnce({
    availability: [{
      id: 'availability-1', providerId: 'provider-42', dayOfWeek,
      startTime: '09:00:00', endTime: '17:00:00', timezone: 'Australia/Sydney',
      validFrom: null, validUntil: null, isAvailable: true,
    }],
    pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
  });
  render(<MemoryRouter initialEntries={['/providers/provider-42']}><Routes>
    <Route path="/providers/:id" element={<PublicProviderProfilePage />} />
  </Routes></MemoryRouter>);

  expect(await screen.findByText('Provider time · Australia/Sydney')).toBeInTheDocument();
  expect(screen.getByText(/Your time .*Europe\/Istanbul/)).toBeInTheDocument();
});

it('shows the public profile in Turkish', async () => {
  await i18n.changeLanguage('tr');
  render(<MemoryRouter initialEntries={['/providers/provider-42']}><Routes>
    <Route path="/providers/:id" element={<PublicProviderProfilePage />} />
  </Routes></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Profesyonel tanıtım' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Teklif iste' })).toBeInTheDocument();
  expect(screen.getByText('0 müşteri değerlendirmesi')).toBeInTheDocument();
});

it('formats the rating and portfolio caption fallback for the selected language', async () => {
  vi.mocked(providerApi.getPublic).mockResolvedValueOnce({ provider: { id: 'provider-42', businessName: 'Test Provider', ratingAverage: 4.5, ratingCount: 2, verificationStatus: 'verified' } } as never);
  vi.mocked(providerApi.listPortfolio).mockResolvedValueOnce({ items: [
    { id: 'item-1', caption: null, mediaUrl: '/portfolio/1.jpg' },
    { id: 'item-2', caption: 'Banyo yenileme', mediaUrl: '/portfolio/2.jpg' },
  ] } as never);
  render(<MemoryRouter initialEntries={['/providers/provider-42']}><Routes>
    <Route path="/providers/:id" element={<PublicProviderProfilePage />} />
  </Routes></MemoryRouter>);
  expect(await screen.findByText('4.5 ★')).toBeInTheDocument();
  expect(await screen.findByText('Recent project')).toBeInTheDocument();
  expect(screen.getByText('Banyo yenileme')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('4,5 ★')).toBeInTheDocument();
  expect(screen.getByText('Son proje')).toBeInTheDocument();
  expect(screen.getByText('Banyo yenileme')).toBeInTheDocument();
});
