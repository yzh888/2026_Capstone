import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiRequest, clearApiCache, configureTokenStore, refreshSession } from './client';
import type { AuthSession } from '../types/api';
const session = (id: string): AuthSession => ({ user: { id, roles: id === 'provider' ? ['customer', 'provider'] : ['customer'] } as AuthSession['user'], tokens: { accessToken: `${id}-access`, refreshToken: `${id}-refresh`, tokenType: 'Bearer', accessExpiresIn: '', refreshExpiresIn: '' } });
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
let current: AuthSession | null;
const setSession = vi.fn((next: AuthSession) => { current = next; });
const clear = vi.fn(() => { current = null; clearApiCache(); });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.clearAllMocks(); clearApiCache(); current = session('provider');
  configureTokenStore({ getAccessToken: () => current?.tokens.accessToken ?? null, getRefreshToken: () => current?.tokens.refreshToken ?? null, setSession, clear });
  vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());
it('rejects a late profile response from an account that has been signed out', async () => {
  let resolve!: (response: Response) => void;
  fetchMock.mockReturnValue(new Promise((r) => { resolve = r; }));
  const request = apiRequest('/users/me');
  const assertion = expect(request).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
  clearApiCache(); current = session('customer');
  resolve(json({ user: session('provider').user }));
  await assertion;
  expect(current.user.id).toBe('customer');
});
it('does not apply an old refresh result to a newly signed-in account', async () => {
  let resolve!: (response: Response) => void;
  fetchMock.mockReturnValue(new Promise((r) => { resolve = r; }));
  const request = refreshSession();
  const assertion = expect(request).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
  clearApiCache(); current = session('customer'); resolve(json(session('provider')));
  await assertion; expect(setSession).not.toHaveBeenCalled(); expect(current.user.id).toBe('customer');
});
it('does not clear the new account after an old authenticated request fails', async () => {
  let resolve!: (response: Response) => void;
  fetchMock.mockReturnValue(new Promise((r) => { resolve = r; }));
  const request = apiRequest('/conversations');
  const assertion = expect(request).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
  clearApiCache(); current = session('customer'); resolve(json({ error: { message: 'Expired' } }, 401));
  await assertion; expect(clear).not.toHaveBeenCalled(); expect(fetchMock).toHaveBeenCalledTimes(1);
});
it('shares concurrent refresh requests for the same tab session', async () => {
  let resolve!: (response: Response) => void;
  fetchMock.mockReturnValue(new Promise((r) => { resolve = r; }));
  const first = refreshSession(); const second = refreshSession();
  resolve(json(session('provider'))); await Promise.all([first, second]);
  expect(fetchMock).toHaveBeenCalledTimes(1); expect(setSession).toHaveBeenCalledTimes(1);
});
it('refreshes the current account and retries using its refreshed token', async () => {
  const rotated = session('provider'); rotated.tokens.accessToken = 'rotated-access';
  fetchMock.mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(json(rotated)).mockResolvedValueOnce(json({ ok: true }));
  await expect(apiRequest('/conversations')).resolves.toEqual({ ok: true });
  expect((fetchMock.mock.calls[2][1]?.headers as Record<string, string>).Authorization).toBe('Bearer rotated-access');
});
it('does not log out a valid account when a refreshed request returns forbidden', async () => {
  fetchMock.mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(json(session('provider'))).mockResolvedValueOnce(json({}, 403));
  await expect(apiRequest('/conversations/private')).rejects.toMatchObject({ status: 403 });
  expect(clear).not.toHaveBeenCalled();
});
