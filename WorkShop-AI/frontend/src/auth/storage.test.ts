import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearTokens, readTokens, writeTokens } from './storage';
import type { AuthTokens } from '../types/api';
function tabStorage(): Storage {
  const items = new Map<string, string>();
  return { get length() { return items.size; }, clear: () => items.clear(), getItem: (key) => items.get(key) ?? null, key: (index) => [...items.keys()][index] ?? null, removeItem: (key) => { items.delete(key); }, setItem: (key, value) => { items.set(key, value); } };
}
const customer: AuthTokens = { accessToken: 'customer-access', refreshToken: 'customer-refresh', tokenType: 'Bearer', accessExpiresIn: '', refreshExpiresIn: '' };
const provider: AuthTokens = { ...customer, accessToken: 'provider-access', refreshToken: 'provider-refresh' };
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());
it('keeps separate customer/provider logins in independent tab stores', () => {
  const first = tabStorage(); const second = tabStorage();
  vi.stubGlobal('sessionStorage', first); writeTokens(customer);
  vi.stubGlobal('sessionStorage', second); expect(readTokens()).toBeNull(); writeTokens(provider);
  vi.stubGlobal('sessionStorage', first); expect(readTokens()).toEqual(customer);
  vi.stubGlobal('sessionStorage', second); expect(readTokens()).toEqual(provider);
  expect(localStorage.getItem('workshop-ai.auth')).toBeNull();
});
it('logging out of one tab does not clear the other tab', () => {
  const first = tabStorage(); const second = tabStorage();
  vi.stubGlobal('sessionStorage', first); writeTokens(customer);
  vi.stubGlobal('sessionStorage', second); writeTokens(provider); clearTokens();
  expect(readTokens()).toBeNull();
  vi.stubGlobal('sessionStorage', first); expect(readTokens()).toEqual(customer);
});
it('never imports an ambiguous legacy account into a fresh tab', () => {
  vi.stubGlobal('sessionStorage', tabStorage());
  localStorage.setItem('workshop-ai.auth', JSON.stringify(provider));
  expect(readTokens()).toBeNull();
});
it('retains the tab login across a module reload, as on page refresh', async () => {
  vi.stubGlobal('sessionStorage', tabStorage()); writeTokens(customer);
  vi.resetModules(); const reloaded = await import('./storage');
  expect(reloaded.readTokens()).toEqual(customer);
});
