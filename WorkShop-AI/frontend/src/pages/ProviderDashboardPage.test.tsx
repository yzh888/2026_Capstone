import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { ProviderDashboardPage } from './ProviderDashboardPage';

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user-1', displayName: 'Ayşe', roles: ['provider'], accountStatus: 'active' } }) }));
vi.mock('../components/bookings/BookingShared', () => ({ UpcomingBookings: () => null }));
vi.mock('../api/provider', () => ({ providerApi: {
  getCurrent: vi.fn(async () => ({ provider: {
    id: 'provider-1', userId: 'user-1', businessName: 'Usta Tamir', profileDescription: null, experienceYears: 0,
    profileImageUrl: null, verificationStatus: 'verified', ratingAverage: 4.5, ratingCount: 2,
  } })),
  listServices: vi.fn(async () => ({ services: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } })),
  listAvailability: vi.fn(async () => ({ availability: [] })),
} }));

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

it('formats the dashboard rating for the selected language', async () => {
  render(<MemoryRouter><ProviderDashboardPage /></MemoryRouter>);
  expect(await screen.findByText('4.5 ★')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('4,5 ★')).toBeInTheDocument();
});
