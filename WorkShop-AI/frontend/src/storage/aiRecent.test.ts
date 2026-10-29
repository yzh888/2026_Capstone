import { beforeEach, expect, it } from 'vitest';
import { recentConversations, rememberConversation } from './aiRecent';
beforeEach(() => localStorage.clear());
it('stores at most 20 IDs and keeps accounts isolated without chat payloads', () => {
  for (let index = 0; index < 30; index++) rememberConversation('account-a', `${String(index).padStart(8, '0')}-1111-4111-8111-111111111111`);
  expect(recentConversations('account-a')).toHaveLength(20); expect(recentConversations('account-b')).toEqual([]);
  const [first, second] = recentConversations('account-a');
  rememberConversation('account-a', first, false, '2026-10-28T10:00:00Z');
  rememberConversation('account-a', second, false, '2026-10-29T10:00:00Z');
  expect(recentConversations('account-a')[0]).toBe(second);
  rememberConversation('account-a', first);
  expect(recentConversations('account-a')[0]).toBe(second);
  const id = recentConversations('account-a')[0]; rememberConversation('account-a', id, true); expect(recentConversations('account-a')).not.toContain(id);
  expect(JSON.parse(localStorage.getItem('workshop-ai.recent-ai.account-a')!)).toEqual(recentConversations('account-a'));
});
it('ignores corrupt local data', () => { localStorage.setItem('workshop-ai.recent-ai.a', '["invalid",{},1]'); expect(recentConversations('a')).toEqual([]); });
