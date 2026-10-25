import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthContext';
import { aiV3Api } from '../api/aiV3';
import { userMessageText } from '../utils/errors';
import { ApiError } from '../api/client';
import { useAiConversation } from './useAiConversation';
import { conversation, conversationId, page, turn, turnId } from '../test/aiV3Fixtures';
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/aiV3', () => ({ aiV3Api: { create: vi.fn(), get: vi.fn(), submit: vi.fn(), remove: vi.fn() } }));
beforeEach(() => {
  vi.resetAllMocks(); vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer-'+crypto.randomUUID() } } as ReturnType<typeof useAuth>);
  vi.mocked(aiV3Api.create).mockResolvedValue(conversation); vi.mocked(aiV3Api.submit).mockResolvedValue(turn()); vi.mocked(aiV3Api.get).mockResolvedValue(page());
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
it('does not erase a newer unsent draft when an immutable old request retry completes', async () => {
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Lost response', null, 'NETWORK_ERROR', undefined));
  const { result } = renderHook(() => useAiConversation());
  await act(async () => result.current.send('The sink leaks'));
  act(() => result.current.setDraft('A separate next reply'));
  await act(async () => result.current.retry());
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1].text).toBe('The sink leaks');
  expect(result.current.draft).toBe('A separate next reply');
});
it('lazily creates on first send, uses server revision, and reloads committed revision', async () => {
  const navigate = vi.fn(); const { result } = renderHook(() => useAiConversation(undefined, navigate));
  expect(aiV3Api.create).not.toHaveBeenCalled();
  await act(async () => result.current.send('The sink leaks'));
  expect(aiV3Api.create).toHaveBeenCalledTimes(1);
  expect(aiV3Api.submit).toHaveBeenCalledWith(conversationId, expect.objectContaining({ expected_revision: 0, text: 'The sink leaks' }), expect.any(AbortSignal));
  expect(result.current.conversation?.state_revision).toBe(7); expect(navigate).toHaveBeenCalledWith(conversationId);
  await act(async () => result.current.send('Tap'));
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1].expected_revision).toBe(7);
  expect(vi.mocked(aiV3Api.submit).mock.calls[0][1].client_request_id).not.toBe(vi.mocked(aiV3Api.submit).mock.calls[1][1].client_request_id);
  expect(aiV3Api.create).toHaveBeenCalledTimes(1);
});
it('loads route history in exact decimal sequence order across pages', async () => {
  const p = page(); vi.mocked(aiV3Api.get).mockResolvedValueOnce({ ...p, messages: [{ ...p.messages[1], sequence_no: '9007199254740993' }], next_cursor: '2' })
    .mockResolvedValueOnce({ ...p, messages: [{ ...p.messages[0], sequence_no: '9007199254740992' }] });
  const { result } = renderHook(() => useAiConversation(conversationId));
  await waitFor(() => expect(result.current.phase).toBe('idle'));
  expect(result.current.canSend).toBe(false); expect(aiV3Api.get).toHaveBeenCalledTimes(1);
  await act(async () => result.current.loadMore());
  expect(result.current.messages.map(m => m.role)).toEqual(['user','assistant']);
  expect(aiV3Api.get).toHaveBeenLastCalledWith(conversationId, expect.objectContaining({ cursor: '2' }), expect.any(AbortSignal));
});
it('prevents concurrent double submits', async () => {
  vi.mocked(aiV3Api.submit).mockImplementation(() => new Promise(() => {}));
  const { result } = renderHook(() => useAiConversation());
  act(() => { void result.current.send('First'); void result.current.send('Second'); });
  await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(1));
});
it('retains the exact receipt and draft after uncertain transport, with explicit same-ID retry only', async () => {
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Lost response', null, 'NETWORK_ERROR', undefined));
  const { result } = renderHook(() => useAiConversation());
  await act(async () => result.current.send('The sink leaks', { currency: 'TRY' }));
  expect(result.current.phase).toBe('uncertain'); expect(result.current.draft).toBe('The sink leaks'); expect(result.current.canRetry).toBe(true);
  const first = structuredClone(vi.mocked(aiV3Api.submit).mock.calls[0][1]);
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
  await act(async () => result.current.retry());
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1]).toEqual(first); expect(result.current.phase).toBe('idle');
});
it('retries uncertain creation with the same create ID without creating during rerenders', async () => {
  vi.mocked(aiV3Api.create).mockRejectedValueOnce(new ApiError('Network',null,'NETWORK_ERROR',undefined));
  const { result, rerender } = renderHook(() => useAiConversation());
  await act(async () => result.current.send('The sink leaks')); rerender();
  const input = vi.mocked(aiV3Api.create).mock.calls[0][0];
  expect(aiV3Api.submit).not.toHaveBeenCalled();
  await act(async () => result.current.retry());
  expect(vi.mocked(aiV3Api.create).mock.calls[1][0]).toEqual(input); expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
});
it('recovers STATE_CONFLICT without a silent resend and uses fresh revision on explicit new input', async () => {
  const { result } = renderHook(() => useAiConversation(conversationId)); await waitFor(() => expect(result.current.phase).toBe('idle'));
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Conflict',409,'STATE_CONFLICT',undefined));
  vi.mocked(aiV3Api.get).mockResolvedValue({ ...page(), state_revision: 12 });
  await act(async () => result.current.send('Tap'));
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1); expect((result.current.notice ? userMessageText(result.current.notice) : '')).toContain('changed');
  expect(result.current.canSend).toBe(false); expect(result.current.conversation?.state_revision).not.toBe(12);
  await act(async () => result.current.reload()); expect(result.current.conversation?.state_revision).toBe(12);
  await act(async () => result.current.send('Drain'));
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1].expected_revision).toBe(12);
});
it('polls a 202 with the exact turn filter and stops at persisted completion', async () => {
  vi.useFakeTimers(); vi.mocked(aiV3Api.submit).mockResolvedValue({ ...turn(), status: 'processing', response: null });
  const { result } = renderHook(() => useAiConversation()); let flight: Promise<void>;
  await act(async () => { flight = result.current.send('The sink leaks'); });
  expect(result.current.phase).toBe('processing'); expect(result.current.canSend).toBe(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); await flight!; });
  expect(aiV3Api.get).toHaveBeenCalledWith(conversationId, expect.objectContaining({ turn_id: turnId }), expect.any(AbortSignal));
  expect(result.current.phase).toBe('idle'); const count = vi.mocked(aiV3Api.get).mock.calls.length;
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); }); expect(aiV3Api.get).toHaveBeenCalledTimes(count);
});
it('bounds polling, retains its receipt and offers persisted-state recovery', async () => {
  vi.useFakeTimers(); vi.mocked(aiV3Api.submit).mockResolvedValue({ ...turn(), status: 'processing', response: null });
  vi.mocked(aiV3Api.get).mockResolvedValue(page(undefined,'processing'));
  const { result, rerender } = renderHook(({id}: {id?: string}) => useAiConversation(id),{initialProps:{id:undefined as string | undefined}});
  await act(async () => { void result.current.send('The sink leaks'); });
  rerender({id:conversationId});
  await act(async () => { await vi.advanceTimersByTimeAsync(100000); });
  expect(aiV3Api.get).toHaveBeenCalledTimes(12); expect(result.current.phase).toBe('uncertain'); expect(result.current.canRetry).toBe(false); expect(result.current.recoveryAvailable).toBe(true); expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
});
it('aborts polling on unmount', async () => {
  vi.useFakeTimers(); vi.mocked(aiV3Api.submit).mockResolvedValue({ ...turn(), status: 'processing', response: null });
  const { result, unmount } = renderHook(() => useAiConversation()); await act(async () => { void result.current.send('The sink leaks'); });
  const signal = vi.mocked(aiV3Api.submit).mock.calls[0][2]; unmount(); expect(signal?.aborted).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); }); expect(aiV3Api.get).not.toHaveBeenCalled();
});
it('clears history and cancels stale reads on account change/logout/navigation', async () => {
  const { result, rerender } = renderHook(({ id }: { id?: string }) => useAiConversation(id), { initialProps: { id: conversationId } });
  await waitFor(() => expect(result.current.messages).toHaveLength(2)); const signal = vi.mocked(aiV3Api.get).mock.calls[0][2];
  vi.mocked(useAuth).mockReturnValue({ user: null } as ReturnType<typeof useAuth>); rerender({ id: conversationId });
  expect(signal?.aborted).toBe(true); expect(result.current.messages).toEqual([]); expect(result.current.canSend).toBe(false);
});
it('recovers an admitted 503 STATE_CONFLICT as a saved failed turn without resending', async () => {
  const error = new ApiError('Failed',503,'STATE_CONFLICT', { details: { conversation_id: conversationId, turn_id: turnId } } as unknown as ApiError['details']);
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(error); vi.mocked(aiV3Api.get).mockResolvedValue(page(undefined,'failed'));
  const { result } = renderHook(() => useAiConversation()); await act(async () => result.current.send('The sink leaks'));
  expect(aiV3Api.get).not.toHaveBeenCalled(); await act(async () => result.current.reload());
  expect(result.current.phase).toBe('error'); expect(result.current.canRetry).toBe(false); expect(result.current.draft).toBe('The sink leaks'); expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
});
it.each(['IDEMPOTENCY_CONFLICT','TURN_IN_PROGRESS'])('recovers %s without automatic resubmission', async code => {
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Conflict',409,code,undefined));
  const { result } = renderHook(() => useAiConversation()); await act(async () => result.current.send('The sink leaks'));
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1); expect(result.current.canRetry).toBe(false); expect(result.current.notice).not.toBe('');
});
it.each(['AI_RATE_LIMITED','RATE_LIMITED'])('honors a 429 %s cooldown without automatic retry', async code => {
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Wait',429,code,undefined,2000));
  const { result } = renderHook(() => useAiConversation()); await act(async () => result.current.send('The sink leaks'));
  expect(result.current.canSend).toBe(false); expect(result.current.cooldownUntil).toBeGreaterThan(Date.now()); expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
});
it.each(['AI_V3_DISABLED','AI_V3_UNAVAILABLE','AI_V3_NOT_READY','AI_V3_TIMEOUT'])('preserves the draft and recovers %s safely', async code => {
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Unavailable',code==='AI_V3_TIMEOUT'?504:503,code,undefined));
  const { result } = renderHook(() => useAiConversation()); await act(async () => result.current.send('The sink leaks'));
  expect(result.current.draft).toBe('The sink leaks'); expect(result.current.notice).not.toBe(''); expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
});
it('keeps an acknowledged request receipt when the following recovery read is rate limited', async () => {
  vi.mocked(aiV3Api.get).mockRejectedValue(new ApiError('Wait',429,'RATE_LIMITED',undefined,2000));
  const { result } = renderHook(() => useAiConversation()); await act(async () => result.current.send('The sink leaks'));
  expect(result.current.phase).toBe('uncertain'); expect(result.current.canSend).toBe(false); expect(result.current.turn?.turn_id).toBe(turnId);
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1); expect(result.current.draft).toBe('The sink leaks');
});
it('does not match an uncertain unknown-ID send merely because history contains identical text', async () => {
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Network',null,'NETWORK_ERROR',undefined));
  const { result } = renderHook(() => useAiConversation()); await act(async () => result.current.send('The sink leaks'));
  expect(aiV3Api.get).not.toHaveBeenCalled(); await act(async () => result.current.reload());
  expect(result.current.messages).toHaveLength(2); expect(result.current.phase).toBe('uncertain'); expect(result.current.canRetry).toBe(true);
  expect(result.current.draft).toBe('The sink leaks'); expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
});
it('preserves unsent conflict input while a different processing turn finishes', async () => {
  vi.useFakeTimers(); vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Busy',409,'TURN_IN_PROGRESS',undefined));
  vi.mocked(aiV3Api.get).mockResolvedValueOnce(page(undefined,'processing')).mockResolvedValue(page());
  const { result } = renderHook(() => useAiConversation()); let flight: Promise<void>;
  await act(async () => { await result.current.send('My unsent new request'); expect(aiV3Api.get).not.toHaveBeenCalled(); flight=result.current.reload(); });
  expect(result.current.phase).toBe('processing');
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); await flight!; });
  expect(result.current.draft).toBe('My unsent new request'); expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
});
it('resumes saved processing on route load and exposes interrupted turns without replay', async () => {
  vi.useFakeTimers(); vi.mocked(aiV3Api.get).mockResolvedValueOnce(page(undefined,'processing')).mockResolvedValue(page(undefined,'interrupted'));
  const { result } = renderHook(() => useAiConversation(conversationId));
  await act(async () => { await Promise.resolve(); }); expect(result.current.phase).toBe('processing');
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(result.current.phase).toBe('error'); expect(result.current.turn?.status).toBe('interrupted'); expect(aiV3Api.submit).not.toHaveBeenCalled();
});
it('cancels and discards a late response from the previous route', async () => {
  let resolve!: (value: ReturnType<typeof page>)=>void;
  vi.mocked(aiV3Api.get).mockReturnValueOnce(new Promise(r=>{resolve=r;})).mockResolvedValue({ ...page(), id:'88888888-8888-4888-8888-888888888888' });
  const { result,rerender } = renderHook(({id})=>useAiConversation(id),{initialProps:{id:conversationId}});
  const signal = vi.mocked(aiV3Api.get).mock.calls[0][2]; rerender({id:'88888888-8888-4888-8888-888888888888'});
  await waitFor(()=>expect(result.current.phase).toBe('idle')); await act(async()=>resolve(page()));
  expect(signal?.aborted).toBe(true); expect(result.current.conversation?.id).toBe('88888888-8888-4888-8888-888888888888');
});
it('deletes explicitly and prevents a new send when route loading never succeeded', async () => {
  vi.mocked(aiV3Api.get).mockRejectedValueOnce(new ApiError('Not found',404,'AI_CONVERSATION_NOT_FOUND',undefined));
  const { result } = renderHook(()=>useAiConversation(conversationId)); await waitFor(()=>expect(result.current.phase).toBe('error'));
  expect(result.current.canSend).toBe(false); await act(async()=>result.current.send('Unsafe send')); expect(aiV3Api.submit).not.toHaveBeenCalled();
  vi.mocked(aiV3Api.get).mockResolvedValue(page()); await act(async()=>result.current.reload());
  await act(async()=>{expect(await result.current.remove()).toBe(true);}); expect(aiV3Api.remove).toHaveBeenCalledWith(conversationId,expect.any(AbortSignal));
});

it('acknowledges only proven admission, once, using the original retry callback', async () => {
  const admitted = vi.fn(); vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Unknown delivery', null, 'NETWORK_ERROR', undefined));
  const { result } = renderHook(() => useAiConversation());
  await act(async () => result.current.send('The sink leaks', { currency: 'TRY' }, admitted));
  expect(admitted).not.toHaveBeenCalled(); expect(result.current.canRetry).toBe(true);
  const receipt = JSON.stringify(vi.mocked(aiV3Api.submit).mock.calls[0][1]);
  await act(async () => result.current.retry());
  expect(admitted).toHaveBeenCalledTimes(1); expect(admitted).toHaveBeenCalledWith(turnId); expect(JSON.stringify(vi.mocked(aiV3Api.submit).mock.calls[1][1])).toBe(receipt);
  await act(async () => result.current.reload()); expect(admitted).toHaveBeenCalledTimes(1);
});

it.each([[400, 'INVALID_AI_INPUT'], [429, 'AI_RATE_LIMITED'], [503, 'AI_V3_TIMEOUT']] as const)('treats %s %s with a turn receipt as admitted even when recovery fails', async (status, code) => {
  vi.useFakeTimers(); const admitted = vi.fn();
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Admitted failure', status, code, { details: { conversation_id: conversationId, turn_id: turnId } } as unknown as ApiError['details'], 1000));
  vi.mocked(aiV3Api.get).mockRejectedValue(new TypeError('Recovery offline'));
  const { result } = renderHook(() => useAiConversation());
  await act(async () => result.current.send('Original admitted input', { currency: 'TRY' }, admitted));
  expect(admitted).toHaveBeenCalledTimes(1); expect(admitted).toHaveBeenCalledWith(turnId); expect(result.current.canSend).toBe(false);
  expect(result.current.turn?.turn_id).toBe(turnId); expect(result.current.phase).toBe('uncertain');
  await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
  expect(result.current.canRetry).toBe(true); expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
});

it.each(['STATE_CONFLICT', 'IDEMPOTENCY_CONFLICT', 'TURN_IN_PROGRESS'])('keeps %s protected if a paginated authoritative recovery is incomplete', async code => {
  const admitted = vi.fn(); const { result } = renderHook(() => useAiConversation(conversationId));
  await waitFor(() => expect(result.current.canSend).toBe(true));
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Conflict', 409, code, undefined));
  vi.mocked(aiV3Api.get).mockResolvedValueOnce({ ...page(), next_cursor: 'next-page' }).mockRejectedValueOnce(new TypeError('Page two lost'));
  await act(async () => result.current.send('Not admitted', null, admitted));
  expect(result.current.freshness).toBe('unconfirmed'); expect(result.current.canSend).toBe(false); expect(result.current.canRetry).toBe(false);
  expect(admitted).not.toHaveBeenCalled();
  await act(async () => result.current.reload()); expect(result.current.nextCursor).toBe('next-page');
  await act(async () => result.current.loadMore()); expect(result.current.canSend).toBe(false); expect(result.current.notice).not.toBeNull();
  await act(async () => { await result.current.send('Blocked'); await result.current.retry(); });
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
  vi.mocked(aiV3Api.get).mockResolvedValue(page());
  await act(async () => result.current.reload()); expect(result.current.canSend).toBe(true); expect(admitted).not.toHaveBeenCalled();
});

it.each(['STATE_CONFLICT', 'IDEMPOTENCY_CONFLICT', 'TURN_IN_PROGRESS'])('keeps %s protected through a processing turn and failed polling, then recovers without replay', async code => {
  vi.useFakeTimers(); const admitted = vi.fn();
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Conflict', 409, code, undefined));
  vi.mocked(aiV3Api.get).mockResolvedValueOnce(page(undefined, 'processing')).mockRejectedValueOnce(new TypeError('Poll offline'));
  const { result } = renderHook(() => useAiConversation()); let flight!: Promise<void>;
  await act(async () => { await result.current.send('Unadmitted new request', null, admitted); expect(aiV3Api.get).not.toHaveBeenCalled(); flight=result.current.reload(); });
  expect(result.current.phase).toBe('processing'); expect(result.current.canSend).toBe(false); expect(admitted).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); await flight; });
  expect(result.current.freshness).toBe('unconfirmed'); expect(result.current.canSend).toBe(false); expect(result.current.canRetry).toBe(false);
  await act(async () => result.current.reload()); expect(result.current.canSend).toBe(true);
  expect(result.current.draft).toBe('Unadmitted new request'); expect(aiV3Api.submit).toHaveBeenCalledTimes(1); expect(admitted).not.toHaveBeenCalled();
});

it('does not enable new sends by finishing an old turn when a reload shows a newer processing turn', async () => {
  vi.useFakeTimers(); const { result } = renderHook(() => useAiConversation());
  await act(async () => result.current.send('The sink leaks'));
  const newer = '88888888-8888-4888-8888-888888888888';
  const active = page(); active.messages.push({ ...active.messages[0], id: newer, turn_id: newer, sequence_no: '3', status: 'processing' });
  const finished = structuredClone(active); finished.messages.at(-1)!.status = 'failed';
  vi.mocked(aiV3Api.get).mockResolvedValueOnce(active).mockResolvedValue(finished);
  let flight!: Promise<void>; await act(async () => { flight = result.current.reload(); });
  expect(result.current.phase).toBe('processing'); expect(result.current.canSend).toBe(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); await flight; });
  expect(result.current.phase).toBe('error'); expect(result.current.canSend).toBe(true); expect(result.current.turn?.turn_id).toBe(newer);
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
});

it('does not acknowledge a cancelled old receipt after starting a new workspace', async () => {
  let resolve!: (value: ReturnType<typeof turn>) => void; const admitted = vi.fn();
  vi.mocked(aiV3Api.submit).mockReturnValueOnce(new Promise(yes => { resolve = yes; }));
  const { result } = renderHook(() => useAiConversation()); let flight!: Promise<void>;
  await act(async () => { flight = result.current.send('Private old input', null, admitted); });
  act(() => result.current.startNew()); await act(async () => { resolve(turn()); await flight; });
  expect(admitted).not.toHaveBeenCalled(); expect(result.current.messages).toEqual([]); expect(result.current.phase).toBe('empty');
});

it.each(['route', 'reload'])('keeps actions protected when %s recovery observes processing and its poll fails', async source => {
  vi.useFakeTimers();
  if (source === 'route') vi.mocked(aiV3Api.get).mockResolvedValueOnce(page(undefined, 'processing')).mockRejectedValueOnce(new TypeError('Poll offline'));
  const { result } = renderHook(() => useAiConversation(source === 'route' ? conversationId : undefined));
  let flight: Promise<void> | undefined;
  if (source === 'reload') {
    await act(async () => result.current.send('The sink leaks'));
    vi.mocked(aiV3Api.get).mockResolvedValueOnce(page(undefined, 'processing')).mockRejectedValueOnce(new TypeError('Poll offline'));
    await act(async () => { flight = result.current.reload(); });
  } else await act(async () => { await Promise.resolve(); });
  expect(result.current.phase).toBe('processing'); expect(result.current.canSend).toBe(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); await flight; });
  expect(result.current.freshness).toBe('unconfirmed'); expect(result.current.canSend).toBe(false); expect(result.current.canRetry).toBe(false);
  await act(async () => result.current.reload()); expect(result.current.canSend).toBe(true);
  expect(aiV3Api.submit).toHaveBeenCalledTimes(source === 'route' ? 0 : 1);
});
