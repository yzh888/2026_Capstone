import { afterEach, expect, it, vi } from 'vitest';
import { apiClient, configureApiTokenStore } from '../../../mobile/src/api/client';
afterEach(() => vi.unstubAllGlobals());
function setup() {
  let owner: string | null = 'account-a';
  let tokens = { accessToken: 'access-a', refreshToken: 'refresh-a', tokenType: 'Bearer' as const, accessExpiresIn: '15m', refreshExpiresIn: '7d' };
  configureApiTokenStore({ getAccountId: () => owner, getTokens: () => tokens, setSession: async () => {}, clear: async () => {} });
  let finish!: (response: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal('fetch', fetch);
  return { fetch, finish: (response: Response) => finish(response), changeAccount: () => { owner = 'account-b'; tokens = { ...tokens, accessToken: 'access-b', refreshToken: 'refresh-b' }; }, rotate: () => { tokens = { ...tokens, accessToken: 'refreshed-a', refreshToken: 'rotated-a' }; } };
}
it('rejects a delayed AI response from the previous account', async () => {
  const session = setup(); const pending = apiClient.getFresh('/ai-v3/conversations/owned'); session.changeAccount(); session.finish(Response.json({ data: 'private-a' }));
  await expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
});
it('does not refresh or replay a delayed 401 using another account', async () => {
  const session = setup(); const pending = apiClient.post('/ai-v3/conversations/owned/messages', { body: { text: 'private-a' } }); session.changeAccount(); session.finish(Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 }));
  await expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' }); expect(session.fetch).toHaveBeenCalledTimes(1);
});
it('does not mistake a token rotation within the same account for an account switch', async () => {
  const session = setup(); const pending = apiClient.getFresh('/ai-v3/conversations/owned'); session.rotate(); session.finish(Response.json({ data: 'saved-a' }));
  await expect(pending).resolves.toEqual({ data: 'saved-a' });
});
