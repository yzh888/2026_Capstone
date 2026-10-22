import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CustomerActivityHeader } from './CustomerActivityHeader';
import { useAuth } from '../auth/AuthContext';
import { supportApi } from '../api/support';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/support', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/support')>(),
  supportApi: { customerActivityNotifications: vi.fn(), markNotificationRead: vi.fn() },
}));
beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  vi.mocked(supportApi.customerActivityNotifications).mockResolvedValue([]);
});

afterEach(cleanup);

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
