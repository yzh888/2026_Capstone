import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CustomerActivityHeader } from './CustomerActivityHeader';
import { useAuth } from '../auth/AuthContext';
import { supportApi } from '../api/support';
import i18n from '../i18n';
import type { Notification } from '../types/api';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/support', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/support')>(),
  supportApi: { customerActivityNotifications: vi.fn(), markNotificationRead: vi.fn() },
}));
const quoteNotification = {
  id: 'n1', type: 'quote_received', title: 'New quote received', body: 'Alex sent you a quote.',
  metadata: { requestId: 'request-1', params: { providerName: 'Alex', amountMinor: 150000, currency: 'TRY' } },
  readAt: '2026-10-01T10:00:00Z', createdAt: '2026-10-01T09:00:00Z',
} as Notification;

const legacyBookingNotification = {
  id: 'n2', type: 'booking_confirmed', title: 'Booking confirmed', body: 'Booking 7f1c is now confirmed.',
  metadata: { bookingId: 'booking-1', status: 'confirmed' }, readAt: '2026-10-01T10:00:00Z', createdAt: '2026-10-01T08:00:00Z',
} as Notification;

beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  vi.mocked(supportApi.customerActivityNotifications).mockResolvedValue([]);
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

it.each([
  ['/customer/requests', 'Requests'],
  ['/customer/bookings', 'Bookings'],
])('links the activity tabs to existing routes from %s', (path, activeLabel) => {
  render(<MemoryRouter initialEntries={[path]}><CustomerActivityHeader /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'My Activity' })).toBeInTheDocument();
  expect(screen.getByText('Track your service requests, confirmed bookings and customer references.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Requests' })).toHaveAttribute('href', '/customer/requests');
  expect(screen.getByRole('link', { name: 'Bookings' })).toHaveAttribute('href', '/customer/bookings');
  expect(screen.getByRole('link', { name: 'References' })).toHaveAttribute('href', '/customer/references');
  expect(screen.getByRole('link', { name: activeLabel })).toHaveClass('active');
});

it('translates notification titles and bodies when the language changes without reloading', async () => {
  vi.mocked(supportApi.customerActivityNotifications).mockResolvedValue([quoteNotification, legacyBookingNotification]);
  render(<MemoryRouter initialEntries={['/customer/requests']}><CustomerActivityHeader /></MemoryRouter>);
  expect(await screen.findByText('New quote received')).toBeInTheDocument();
  expect(screen.getByText('Alex sent you a quote of ₺1,500.00.')).toBeInTheDocument();
  expect(screen.getByText('Booking booking-1 is now confirmed.')).toBeInTheDocument();
  const loadsBeforeSwitch = vi.mocked(supportApi.customerActivityNotifications).mock.calls.length;

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByText('Yeni teklif alındı')).toBeInTheDocument();
  expect(screen.getByText('Alex size ₺1.500,00 tutarında bir teklif gönderdi.')).toBeInTheDocument();
  expect(screen.getByText('booking-1 numaralı rezervasyon onaylandı.')).toBeInTheDocument();
  expect(supportApi.customerActivityNotifications).toHaveBeenCalledTimes(loadsBeforeSwitch);
});

it('keeps the booking id from a status change in both languages', async () => {
  vi.mocked(supportApi.customerActivityNotifications).mockResolvedValue([{
    ...legacyBookingNotification,
    metadata: { bookingId: 'booking-1', status: 'confirmed', params: { bookingId: 'booking-1', status: 'confirmed' } },
  }]);
  render(<MemoryRouter initialEntries={['/customer/bookings']}><CustomerActivityHeader /></MemoryRouter>);
  expect(await screen.findByText('Booking booking-1 is now confirmed.')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('booking-1 numaralı rezervasyon onaylandı.')).toBeInTheDocument();
});

it('shows the stored body for a notification type this client does not know', async () => {
  vi.mocked(supportApi.customerActivityNotifications).mockResolvedValue([
    { ...quoteNotification, type: 'loyalty_bonus', title: 'Bonus', body: 'You earned a bonus.', metadata: { requestId: 'request-1' } },
  ]);
  render(<MemoryRouter initialEntries={['/customer/requests']}><CustomerActivityHeader /></MemoryRouter>);
  await act(() => i18n.changeLanguage('tr'));
  expect(await screen.findByText('You earned a bonus.')).toBeInTheDocument();
});

it('updates a visible refund notification after a language switch and keeps its amount', async () => {
  vi.mocked(supportApi.customerActivityNotifications).mockResolvedValue([{
    id: 'n3', type: 'payment_refunded', title: 'Payment refunded', body: 'A refund of TRY 180.00 was issued to the original card.',
    metadata: { bookingId: 'booking-1', params: { amountMinor: 18000, currency: 'TRY' } }, readAt: null, createdAt: '2026-10-01T09:00:00Z',
  } as Notification]);
  render(<MemoryRouter initialEntries={['/customer/bookings']}><CustomerActivityHeader /></MemoryRouter>);
  expect(await screen.findByText('Payment refunded')).toBeInTheDocument();
  expect(screen.getByText('A refund of ₺180.00 was issued to the original card.')).toBeInTheDocument();
  const loads = vi.mocked(supportApi.customerActivityNotifications).mock.calls.length;

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByText('Ödeme iade edildi')).toBeInTheDocument();
  expect(screen.getByText('₺180,00 tutarında bir iade orijinal karta yapıldı.')).toBeInTheDocument();
  expect(supportApi.customerActivityNotifications).toHaveBeenCalledTimes(loads);
});
