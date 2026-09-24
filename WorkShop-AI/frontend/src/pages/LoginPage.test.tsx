import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { LoginPage } from './LoginPage';
import { useAuth } from '../auth/AuthContext';
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
afterEach(cleanup);
it('preserves the booking quote query when authentication rerenders the login page', async () => {
  vi.mocked(useAuth).mockReturnValue({ isLoading: false, user: { roles: ['customer'] } } as ReturnType<typeof useAuth>);
  function Target() { const l = useLocation(); return <p>{l.pathname}{l.search}</p>; }
  render(<MemoryRouter initialEntries={[{ pathname: '/login', state: { from: { pathname: '/customer/bookings/new', search: '?quoteId=accepted-quote' } } }]}><Routes><Route path="/login" element={<LoginPage />} /><Route path="*" element={<Target />} /></Routes></MemoryRouter>);
  expect(await screen.findByText('/customer/bookings/new?quoteId=accepted-quote')).toBeInTheDocument();
});
