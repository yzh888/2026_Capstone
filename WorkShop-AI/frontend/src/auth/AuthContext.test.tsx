import { cacheSearchResponse, setComparisonSelection, selectedComparisonServices } from '../utils/searchComparison';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';
import { authApi } from '../api/auth';
import { readTokens } from './storage';
import type { AuthSession } from '../types/api';
vi.mock('../api/auth', () => ({ authApi: { login: vi.fn(), logout: vi.fn(), me: vi.fn(), register: vi.fn() } }));
let context: ReturnType<typeof useAuth>;
function State() { context = useAuth(); return <p>{context.user ? `${context.user.id}:${context.user.roles.join(',')}` : 'signed out'}</p>; }
function session(id: string): AuthSession {
  return { user: { id, roles: id === 'provider' ? ['customer', 'provider'] : ['customer'] } as AuthSession['user'], tokens: { accessToken: `${id}-access`, refreshToken: `${id}-refresh`, tokenType: 'Bearer', accessExpiresIn: '', refreshExpiresIn: '' } };
}
beforeEach(() => { vi.resetAllMocks(); sessionStorage.clear(); localStorage.clear(); });
afterEach(cleanup);
it('a delayed logout cannot remove a subsequent customer login or restore provider roles', async () => {
  vi.mocked(authApi.login).mockResolvedValueOnce(session('provider')).mockResolvedValueOnce(session('customer'));
  let finish!: (value: { message: string }) => void;
  vi.mocked(authApi.logout).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  render(<AuthProvider><State /></AuthProvider>);
  await waitFor(() => expect(context.isLoading).toBe(false));
  await act(async () => { await context.login({ email: 'provider@example.test', password: 'test-only' }); });
  let logout!: Promise<void>;
  act(() => { logout = context.logout(); });
  expect(screen.getByText('signed out')).toBeInTheDocument();
  await act(async () => { await context.login({ email: 'customer@example.test', password: 'test-only' }); });
  await act(async () => { finish({ message: 'Signed out' }); await logout; });
  expect(screen.getByText('customer:customer')).toBeInTheDocument();
  expect(readTokens()?.accessToken).toBe('customer-access');
});
it('ignores a delayed provider profile update after another account signs in', async () => {
  vi.mocked(authApi.login).mockResolvedValueOnce(session('provider')).mockResolvedValueOnce(session('customer'));
  render(<AuthProvider><State /></AuthProvider>);
  await waitFor(() => expect(context.isLoading).toBe(false));
  await act(async () => { await context.login({ email: 'provider@example.test', password: 'test-only' }); });
  await act(async () => { await context.login({ email: 'customer@example.test', password: 'test-only' }); });
  act(() => context.updateUser(session('provider').user));
  expect(screen.getByText('customer:customer')).toBeInTheDocument();
});

it('clears comparison snapshots on account switch and logout', async () => {
 vi.mocked(authApi.login).mockResolvedValueOnce(session('one')).mockResolvedValueOnce(session('two'));
 render(<AuthProvider><State /></AuthProvider>);
 await waitFor(() => expect(context.isLoading).toBe(false));
 await act(async () => { await context.login({email: 'one@example.test', password: 'test'}); });
 const select = () => {
  cacheSearchResponse('a', {results: [{serviceId: 'chosen'}], pagination: {}} as any);
  setComparisonSelection('a', ['chosen']);
  expect(selectedComparisonServices()).toHaveLength(1);
 };
 select();
 await act(async () => { await context.login({email: 'two@example.test', password: 'test'}); });
 expect(selectedComparisonServices()).toEqual([]);
 select();
 await act(async () => { await context.logout(); });
 expect(selectedComparisonServices()).toEqual([]);
});
