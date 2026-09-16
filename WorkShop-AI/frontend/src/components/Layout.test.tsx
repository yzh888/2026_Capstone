import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Layout } from './Layout';
import { useAuth } from '../auth/AuthContext';
import { RoleGuard } from '../routes/RoleGuard';
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
beforeEach(() => vi.mocked(useAuth).mockReturnValue({ user: { id: 'dual', roles: ['customer', 'provider'] } } as ReturnType<typeof useAuth>));
afterEach(cleanup);
function mount(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route element={<RoleGuard allowed={['customer']} />}><Route element={<Layout workspace="customer" />}><Route path="/customer/*" element={<p>Customer content</p>} /></Route></Route>
    <Route element={<RoleGuard allowed={['provider']} />}><Route element={<Layout workspace="provider" />}><Route path="/provider/*" element={<p>Provider content</p>} /></Route></Route>
    <Route path="/forbidden" element={<p>Access denied</p>} />
  </Routes></MemoryRouter>);
}
it('shows customer navigation only even when the account also owns a provider role', () => {
  mount('/customer');
  expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('href', '/customer/search');
  expect(screen.getByRole('link', { name: 'My Requests' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Services' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /^Requests$/ })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Account' })).toHaveAttribute('href', '/customer/account');
});
it('shows provider navigation only and switches the whole workspace', async () => {
  const user = userEvent.setup(); mount('/provider');
  expect(screen.getByRole('link', { name: 'Services' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Search' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'My Requests' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Messages' })).toHaveAttribute('href', '/provider/messages');
  await user.click(screen.getByRole('link', { name: 'Switch to Customer' }));
  expect(screen.getByText('Customer content')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Messages' })).toHaveAttribute('href', '/customer/messages');
  expect(screen.queryByRole('link', { name: 'Services' })).not.toBeInTheDocument();
});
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
it('removes the switch when a different customer-only account replaces a dual-role session', () => {
  const view = render(<MemoryRouter initialEntries={['/customer']}><Layout workspace="customer" /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Switch to Provider' })).toBeInTheDocument();
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'another-account', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  view.rerender(<MemoryRouter initialEntries={['/customer']}><Layout workspace="customer" /></MemoryRouter>);
  expect(screen.queryByRole('link', { name: 'Switch to Provider' })).not.toBeInTheDocument();
});
