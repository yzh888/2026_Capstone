import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Layout } from './Layout';
import { useAuth } from '../auth/AuthContext';
import { RoleGuard } from '../routes/RoleGuard';
import { supportApi } from '../api/support';
import i18n from '../i18n';
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/support', () => ({ supportApi: {
  unreadMessageNotifications: vi.fn(),
  customerActivityNotifications: vi.fn(async () => []),
  providerUnreadMessageNotifications: vi.fn(async () => []),
  providerActivityNotifications: vi.fn(async () => ({ requests: [], bookings: [] })),
} }));
beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'dual', roles: ['customer', 'provider'] } } as ReturnType<typeof useAuth>);
  vi.mocked(supportApi.unreadMessageNotifications).mockResolvedValue([]);
});
afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});
function mount(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route element={<RoleGuard allowed={['customer']} />}><Route element={<Layout workspace="customer" />}><Route path="/customer/*" element={<p>Customer content</p>} /></Route></Route>
    <Route element={<RoleGuard allowed={['provider']} />}><Route element={<Layout workspace="provider" />}><Route path="/provider/*" element={<p>Provider content</p>} /></Route></Route>
    <Route path="/forbidden" element={<p>Access denied</p>} />
  </Routes></MemoryRouter>);
}
it('shows customer navigation for a customer-only account', () => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  mount('/customer');
  expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('href', '/customer/search');
  expect(screen.getByRole('link', { name: 'My Activity' })).toHaveAttribute('href', '/customer/requests');
  expect(screen.queryByRole('link', { name: 'My Requests' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Bookings' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Services' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /^Requests$/ })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Account' })).toHaveAttribute('href', '/customer/account');
});
it.each(['/customer/requests', '/customer/requests/request-1', '/customer/bookings', '/customer/bookings/booking-1'])(
  'keeps My Activity active on %s',
  (path) => {
    mount(path);
    expect(screen.getByRole('link', { name: 'My Activity' })).toHaveClass('active');
  },
);
it('shows provider navigation only for a dual-role account', () => {
  mount('/provider');
  expect(screen.queryByRole('link', { name: 'Services' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Search' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'My Requests' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Messages' })).toHaveAttribute('href', '/provider/messages');
  expect(screen.getByText('My Jobs')).toBeInTheDocument();
  const providerNavigation = screen.getByRole('navigation', { name: 'Provider navigation' });
  expect(within(providerNavigation).getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Dashboard',
    'Messages',
    'Requests',
    'Bookings',
  ]);
  expect(screen.queryByRole('link', { name: /Switch to Customer|Switch to Provider/ })).not.toBeInTheDocument();
});
it.each(['/provider/requests', '/provider/requests/request-1', '/provider/bookings', '/provider/bookings/booking-1'])(
  'marks My Jobs active on %s',
  (path) => {
    mount(path);
    expect(screen.getByText('My Jobs').closest('.workspace-nav-group')).toHaveClass('is-active');
  },
);
it('denies direct provider routes to a customer-only account', () => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  mount('/provider/messages'); expect(screen.getByText('Access denied')).toBeInTheDocument();
});
it('never offers a provider switch to an independent customer-only account', () => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer-only', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  mount('/customer');
  expect(screen.queryByRole('link', { name: 'Switch to Provider' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Switch to Customer' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Services' })).not.toBeInTheDocument();
});
it('never renders a workspace switch after an account changes', () => {
  const view = render(<MemoryRouter initialEntries={['/customer']}><Layout workspace="customer" /></MemoryRouter>);
  expect(screen.queryByRole('link', { name: 'Switch to Provider' })).not.toBeInTheDocument();
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'another-account', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  view.rerender(<MemoryRouter initialEntries={['/customer']}><Layout workspace="customer" /></MemoryRouter>);
  expect(screen.queryByRole('link', { name: 'Switch to Provider' })).not.toBeInTheDocument();
});
it('shows a Messages dot when an unread message notification exists', async () => {
  vi.mocked(supportApi.unreadMessageNotifications).mockResolvedValue([{ id: 'n1' }] as never);
  mount('/customer');
  const messages = screen.getByRole('link', { name: 'Messages' });
  await waitFor(() => expect(messages.querySelector('.message-unread-dot')).toBeInTheDocument());
});
it('switches the customer navigation to Turkish without leaving the page', async () => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  mount('/customer/requests');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'tr');
  expect(screen.getByRole('link', { name: 'Etkinliklerim' })).toHaveClass('active');
  expect(screen.getByRole('button', { name: 'Çıkış yap' })).toBeInTheDocument();
  expect(screen.getByText('Customer content')).toBeInTheDocument();
});
it('offers the language selector in the provider sidebar', async () => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'provider', roles: ['provider'] } } as ReturnType<typeof useAuth>);
  mount('/provider');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'tr');
  expect(screen.getByText('Hizmet veren çalışma alanı')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Hesap' })).toHaveAttribute('href', '/provider/account');
});
