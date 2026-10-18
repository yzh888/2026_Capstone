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
    <Route element={<RoleGuard allowed={['admin']} />}><Route element={<Layout workspace="admin" />}><Route path="/admin/*" element={<p>Admin content</p>} /></Route></Route>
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
it('shows the admin sidebar links for an admin account', () => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'admin', roles: ['admin'] } } as ReturnType<typeof useAuth>);
  mount('/admin');
  const adminNavigation = screen.getByRole('navigation', { name: 'Admin navigation' });
  expect(within(adminNavigation).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
    ['Overview', '/admin'],
    ['Providers', '/admin/providers'],
    ['Service Listings', '/admin/services'],
    ['Provider Credentials', '/admin/credentials'],
    ['Payment Records', '/admin/payments'],
  ]);
  expect(within(adminNavigation).getByRole('link', { name: 'Overview' })).toHaveClass('active');
  expect(screen.getByRole('link', { name: 'My Account' })).toHaveAttribute('href', '/admin/account');
});
it.each([
  ['/admin/providers', 'Providers'],
  ['/admin/services', 'Service Listings'],
  ['/admin/credentials', 'Provider Credentials'],
  ['/admin/payments', 'Payment Records'],
])('marks only the matching admin link active on %s', (path, name) => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'admin', roles: ['admin'] } } as ReturnType<typeof useAuth>);
  mount(path);
  const adminNavigation = screen.getByRole('navigation', { name: 'Admin navigation' });
  expect(within(adminNavigation).getAllByRole('link').filter((link) => link.classList.contains('active')).map((link) => link.textContent)).toEqual([name]);
});
it('switches the admin sidebar to Turkish without leaving the page', async () => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'admin', roles: ['admin'] } } as ReturnType<typeof useAuth>);
  mount('/admin/payments');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'tr');
  const adminNavigation = screen.getByRole('navigation', { name: 'Yönetici menüsü' });
  expect(within(adminNavigation).getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Genel bakış',
    'Hizmet verenler',
    'Hizmet ilanları',
    'Hizmet veren belgeleri',
    'Ödeme kayıtları',
  ]);
  expect(within(adminNavigation).getByRole('link', { name: 'Ödeme kayıtları' })).toHaveClass('active');
  expect(screen.getByText('Yönetici çalışma alanı')).toBeInTheDocument();
  expect(screen.getByText('Admin content')).toBeInTheDocument();
});
it('keeps non-admin accounts out of admin routes', () => {
  mount('/admin/payments');
  expect(screen.getByText('Access denied')).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Admin navigation' })).not.toBeInTheDocument();
});
