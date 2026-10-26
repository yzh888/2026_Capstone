import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createConversationStore, mergeMessages } from './aiConversationStore';
import { aiV3Api } from '../api/aiV3';
import { ApiError } from '../api/client';
import { userMessageText, type UserMessage } from '../utils/errors';
import { createConversationStore as createMobile } from '../../../mobile/src/hooks/aiConversationStore';
import { aiV3Api as mobileApi } from '../../../mobile/src/api/aiV3';
import { ApiError as MobileError } from '../../../mobile/src/api/client';
import { userMessageText as mobileUserMessageText, type UserMessage as MobileUserMessage } from '../../../mobile/src/utils/errors';
import type { AiConversation, AiMessage, ConversationPage, TurnResult } from '../types/aiV3';
vi.mock('../api/aiV3', () => ({ aiV3Api: { create: vi.fn(), get: vi.fn(), submit: vi.fn(), remove: vi.fn() } }));
vi.mock('../../../mobile/src/api/aiV3', () => ({ aiV3Api: { create: vi.fn(), get: vi.fn(), submit: vi.fn(), remove: vi.fn() } }));
// Mobile's i18n saves the language with expo-secure-store (React Native), which cannot load under Vitest.
vi.mock('../../../mobile/src/i18n/languageStorage', () => ({ LANGUAGE_STORAGE_KEY: 'test', readSavedLanguage: vi.fn(async () => null), saveLanguage: vi.fn(async () => undefined) }));
import { id, conversation, origin, result, page } from '../test/aiFixtures';
const turn = origin.id;
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
// Both platforms keep notices as translatable message objects and render them with their own i18n.
const webNotice = (notice: unknown) => userMessageText(notice as UserMessage);
const mobileNotice = (notice: unknown) => mobileUserMessageText(notice as MobileUserMessage);
for (const [platform, create, platformApi, ErrorType, noticeText] of [['Web', createConversationStore, aiV3Api, ApiError, webNotice], ['Mobile', createMobile, mobileApi, MobileError, mobileNotice]] as const) {
  // These shared lifecycle fixtures contain only ordinary V3 responses. Web's
  // optional Pricing union does not change the Mobile mock's runtime assertions.
  const api=platformApi as typeof aiV3Api;
  describe(`${platform} AI lifecycle`, () => {
    const options = () => ({ uuid: () => crypto.randomUUID(), locale: () => 'en-AU', onCreated: vi.fn(), onRemember: vi.fn(), onForget: vi.fn() });
    beforeEach(() => { vi.resetAllMocks(); vi.mocked(api.create).mockResolvedValue(conversation); vi.mocked(api.submit).mockResolvedValue(result); vi.mocked(api.get).mockResolvedValue(page()); });
    afterEach(() => vi.useRealTimers());
    it('does not create on entry, typing, or invalid submissions', async () => {
      const s = create(options()); await s.open(); s.setDraft('Draft'); await s.send(' '); await s.send('x'.repeat(2001));
      expect(api.create).not.toHaveBeenCalled(); expect(api.submit).not.toHaveBeenCalled();
    });
    it('creates once despite duplicate sends, and does not read again on route handoff', async () => {
      const pending = deferred<AiConversation>(); vi.mocked(api.create).mockReturnValueOnce(pending.promise);
      const s = create(options()); const sending = s.send('Need cleaning'); await s.send('Need cleaning'); pending.resolve(conversation); await sending; await s.open(id);
      expect(api.create).toHaveBeenCalledTimes(1); expect(api.submit).toHaveBeenCalledTimes(1); expect(api.get).toHaveBeenCalledTimes(1);
      await s.send('Another question'); expect(api.create).toHaveBeenCalledTimes(1); expect(api.submit).toHaveBeenCalledTimes(2);
    });
    it('never automatically resends uncertain delivery; explicit retry preserves the body', async () => {
      vi.mocked(api.submit).mockRejectedValueOnce(new TypeError('Offline')); const s = create(options()); await s.send('Need cleaning', { currency: 'TRY' });
      const body = vi.mocked(api.submit).mock.calls[0][1]; expect(s.getSnapshot().phase).toBe('uncertain'); expect(s.getSnapshot().draft).toBe('Need cleaning'); expect(api.get).not.toHaveBeenCalled();
      s.setDraft('Edited locally'); await s.send(); expect(vi.mocked(api.submit).mock.calls[1][1]).toEqual(body);
    });
    it('preserves creation identity after a lost response', async () => {
      vi.mocked(api.create).mockRejectedValueOnce(new TypeError('Offline')); const s = create(options()); await s.send('Need cleaning'); const body = vi.mocked(api.create).mock.calls[0][0];
      expect(api.submit).not.toHaveBeenCalled(); await s.send(); expect(vi.mocked(api.create).mock.calls[1][0]).toEqual(body);
    });
    it('pages only on explicit action and blocks sending until saved history is current', async () => {
      vi.mocked(api.get).mockResolvedValueOnce(page([origin], '1')).mockResolvedValueOnce(page([{ ...origin, id, sequence_no: '2' }]));
      const s = create(options()); await s.open(id); expect(api.get).toHaveBeenCalledTimes(1); expect(s.canSend()).toBe(false); await s.reload(true);
      expect(api.get).toHaveBeenLastCalledWith(id, { cursor: '1', limit: 100 }, expect.any(AbortSignal)); expect(s.getSnapshot().messages).toHaveLength(2); expect(s.canSend()).toBe(true);
    });
    it('ignores late private history after a conversation switch', async () => {
      const pending = deferred<ConversationPage>(); vi.mocked(api.get).mockReturnValueOnce(pending.promise); const s = create(options()); const old = s.open(id); await s.open(); pending.resolve(page()); await old;
      expect(s.getSnapshot().conversation).toBeNull(); expect(s.getSnapshot().messages).toEqual([]);
    });
    it('stops background polling without replaying a mutation', async () => {
      vi.useFakeTimers(); vi.mocked(api.submit).mockResolvedValueOnce({ ...result, status: 'processing' }); const s = create(options()); const pending = s.send('Need cleaning'); await vi.advanceTimersByTimeAsync(0); s.suspend(); await pending; await vi.advanceTimersByTimeAsync(20000);
      expect(api.get).not.toHaveBeenCalled(); expect(s.getSnapshot().phase).toBe('uncertain'); s.dispose();
    });
    it('honours 429 cooldown without any automatic read or retry', async () => {
      vi.useFakeTimers(); vi.mocked(api.submit).mockRejectedValueOnce(new ErrorType('Limited', 429, 'AI_RATE_LIMITED', undefined, 3000)); const s = create(options()); await s.send('Need cleaning');
      expect(api.get).not.toHaveBeenCalled(); expect(s.canSend()).toBe(false); await s.send('again'); expect(api.submit).toHaveBeenCalledTimes(1); await vi.advanceTimersByTimeAsync(3001); expect(s.canSend()).toBe(true); s.dispose();
    });
    it('preserves account cooldown when starting a new conversation or remounting', async () => {
      vi.useFakeTimers(); const callbacks = { ...options(), owner: platform + '-limited-account' };
      vi.mocked(api.submit).mockRejectedValueOnce(new ErrorType('Limited', 429, 'AI_RATE_LIMITED', undefined, 3000));
      const s = create(callbacks); await s.send('Need cleaning'); s.startNew(); expect(s.canSend()).toBe(false); s.dispose();
      const reopened = create(callbacks); expect(reopened.canSend()).toBe(false);
      await vi.advanceTimersByTimeAsync(3001); expect(reopened.canSend()).toBe(true); reopened.dispose();
    });
    it('stops polling at its bound and leaves an explicit recovery action', async () => {
      vi.useFakeTimers(); vi.mocked(api.submit).mockResolvedValueOnce({ ...result, status: 'processing' });
      vi.mocked(api.get).mockResolvedValue(page([{ ...origin, status: 'processing', finished_at: null }]));
      const s = create(options()); const sending = s.send('Need cleaning'); await vi.advanceTimersByTimeAsync(120000); await sending;
      expect(api.get).toHaveBeenCalledTimes(12); expect(s.getSnapshot().phase).toBe('uncertain');
      await vi.advanceTimersByTimeAsync(120000); expect(api.get).toHaveBeenCalledTimes(12); s.dispose();
    });
    it('requires explicit recovery after a revision conflict', async () => {
      const s = create(options()); await s.open(id); vi.mocked(api.submit).mockRejectedValueOnce(new ErrorType('Changed', 409, 'STATE_CONFLICT', undefined)); await s.send('Need cleaning');
      expect(s.canSend()).toBe(false); expect(api.get).toHaveBeenCalledTimes(1); await s.reload(); expect(s.canSend()).toBe(true); expect(s.getSnapshot().draft).toBe('Need cleaning');
    });
    it('displays disabled errors without automatic recovery', async () => {
      vi.mocked(api.create).mockRejectedValueOnce(new ErrorType('Disabled', 503, 'AI_V3_DISABLED', undefined)); const s = create(options()); await s.send('Need cleaning');
      expect(noticeText(s.getSnapshot().notice)).toContain('disabled'); expect(api.get).not.toHaveBeenCalled(); expect(api.create).toHaveBeenCalledTimes(1);
    });
    it('removes inaccessible IDs from the device index', async () => {
      const callbacks = options(); vi.mocked(api.get).mockRejectedValueOnce(new ErrorType('Missing', 404, 'AI_CONVERSATION_NOT_FOUND', undefined)); const s = create(callbacks); await s.open(id);
      expect(callbacks.onForget).toHaveBeenCalledWith(id); expect(s.getSnapshot().phase).toBe('error');
    });
    it('polls only processing turns and stops at terminal state', async () => {
      vi.useFakeTimers(); vi.mocked(api.submit).mockResolvedValueOnce({ ...result, status: 'processing' }); const s = create(options()); const pending = s.send('Need cleaning'); await vi.advanceTimersByTimeAsync(2100); await pending;
      expect(api.get).toHaveBeenCalledTimes(1); expect(s.getSnapshot().phase).toBe('idle'); await vi.advanceTimersByTimeAsync(20000); expect(api.get).toHaveBeenCalledTimes(1); s.dispose();
    });
  });
}
it('deduplicates by ID and preserves bigint sequence order without merging equal text', () => {
  const a = { ...origin, sequence_no: '9007199254740993' }, b = { ...origin, id, sequence_no: '9007199254740992' };
  expect(mergeMessages([a], [b, { ...a, status: 'failed' }]).map(message => message.id)).toEqual([id, turn]);
  expect(mergeMessages([a], [{ ...a, status: 'failed' }])[0].status).toBe('failed');
});
