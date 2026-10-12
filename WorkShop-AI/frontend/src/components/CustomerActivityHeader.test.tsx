import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { supportApi } from '../api/support';
import { useAuth } from '../auth/AuthContext';
import i18n from '../i18n';
import type { Notification } from '../types/api';
import { CustomerActivityHeader } from './CustomerActivityHeader';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/support', () => ({
  supportApi: { customerActivityNotifications: vi.fn(), markNotificationRead: vi.fn() },
  customerActivityNotificationPath: () => '/customer/requests/request-1',
}));

const quoteNotification = {
  id: 'n1', type: 'quote_received', title: 'New quote received', body: 'Alex sent you a quote.',
  metadata: { requestId: 'request-1' }, readAt: '2026-10-01T10:00:00Z', createdAt: '2026-10-01T09:00:00Z',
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

it('translates a notification title by its type when the language changes', async () => {
  vi.mocked(supportApi.customerActivityNotifications).mockResolvedValue([quoteNotification]);
  render(<MemoryRouter initialEntries={['/customer/requests']}><CustomerActivityHeader /></MemoryRouter>);
  expect(await screen.findByText('New quote received')).toBeInTheDocument();
  const loadsBeforeSwitch = vi.mocked(supportApi.customerActivityNotifications).mock.calls.length;

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByText('Yeni teklif alındı')).toBeInTheDocument();
  expect(screen.getByText('Alex sent you a quote.')).toBeInTheDocument();
  expect(supportApi.customerActivityNotifications).toHaveBeenCalledTimes(loadsBeforeSwitch);
});
