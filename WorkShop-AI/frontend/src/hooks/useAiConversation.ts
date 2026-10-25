import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { aiV3Api } from '../api/aiV3';
import { ApiError } from '../api/client';
import { AiV3ProtocolError } from '../api/aiV3Protocol';
import type { AiContext, AiConversation, AiMessage, ConversationPage, CreateConversationInput, PublicResponse, SubmitMessageInput, TurnResult } from '../types/aiV3';

type Phase = 'empty' | 'loading' | 'idle' | 'sending' | 'processing' | 'uncertain' | 'error';
interface View {
  owner: string | undefined; conversation: AiConversation | null; messages: AiMessage[];
  phase: Phase; draft: string; notice: string; errorCode: string; turn: TurnResult | null; cooldownUntil: number;
  freshness?: 'confirmed' | 'unconfirmed'; recoveryAvailable?: boolean;
}
const empty = (owner?: string): View => ({ owner, conversation: null, messages: [], phase: 'empty', draft: '', notice: '', errorCode: '', turn: null, cooldownUntil: 0 });
const POLL_LIMIT = 30;
const POLL_DELAY = 2000;
const RECOVERY_SUCCEEDED = 'This conversation changed. Saved state has been reloaded. Review it before sending again.';
const RECOVERY_FAILED = 'Could not refresh the latest conversation state. Retry recovery before sending another message.';
function orderedMessages(previous: AiMessage[], incoming: AiMessage[]) {
  const byId = new Map(previous.map(m => [m.id, m]));
  incoming.forEach(m => byId.set(m.id, m));
  return [...byId.values()].sort((a, b) => BigInt(a.sequence_no) < BigInt(b.sequence_no) ? -1 : BigInt(a.sequence_no) > BigInt(b.sequence_no) ? 1 : 0);
}
function waitForPoll(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, POLL_DELAY);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}
function safeError(error: unknown) {
  if (error instanceof AiV3ProtocolError) return { code: 'FRONTEND_PROTOCOL_ERROR', message: error.message, turnId: undefined, retryAfterMs: 0 };
  if (!(error instanceof ApiError)) return { code: 'NETWORK_ERROR', message: 'The result could not be confirmed. Reload saved conversation state before retrying.', turnId: undefined, retryAfterMs: 0 };
  const details: unknown = error.details?.details;
  const turnId = details && typeof details === 'object' && 'turn_id' in details && typeof details.turn_id === 'string' ? details.turn_id : undefined;
  const messages: Record<string, string> = {
    STATE_CONFLICT: 'This conversation changed. Refresh saved state before sending again.',
    IDEMPOTENCY_CONFLICT: 'This request ID conflicts with earlier input. Reload saved state and start a new message explicitly.',
    TURN_IN_PROGRESS: 'A turn is already processing. Wait for the saved result before sending again.',
    AI_RATE_LIMITED: 'AI request limit reached. Please wait, or start a new conversation if the turn limit was reached.',
    RATE_LIMITED: 'Too many requests. Please wait before trying again.',
    AI_V3_DISABLED: 'AI assistance is currently disabled. You can browse services manually.',
    AI_V3_UNAVAILABLE: 'AI assistance is unavailable. Reload saved state to check whether your turn was received.',
    AI_V3_NOT_READY: 'AI assistance is not ready. You can browse services manually.',
    AI_V3_TIMEOUT: 'The AI turn timed out. Reload saved state to check its final status.',
    AI_CONVERSATION_NOT_FOUND: 'This AI conversation could not be found for your account.',
  };
  return { code: error.code, message: messages[error.code] || (error.status === 429 ? messages.RATE_LIMITED : 'AI request failed. Reload saved state or browse services manually.'), turnId, retryAfterMs: error.retryAfterMs };
}

/** Server-owned history/revisions; pending request bodies are immutable retry receipts. */
export function useAiConversation(routeId?: string, onCreated?: (id: string) => void) {
  const { user } = useAuth();
  const owner = user?.id;
  const [view, setView] = useState<View>(() => empty(owner));
  const current = useRef(view);
  const controller = useRef(new AbortController());
  const busy = useRef(false);
  const pending = useRef<SubmitMessageInput | null>(null);
  // Local acknowledgment belongs to this exact receipt, including explicit retry.
  // It is never serialized and does not assert that working task edits committed.
  const admissionCallback = useRef<((turnId: string) => void) | null>(null);
  // A definitively rejected receipt is retained through failed conflict recovery,
  // but cannot be replayed. Only a fresh full read releases it for a new user action.
  const rejected = useRef<SubmitMessageInput | null>(null);
  const creation = useRef<CreateConversationInput | null>(null);
  const acknowledgedTurn = useRef<string | null>(null);
  const localId = useRef<string | undefined>(undefined);
  const route = useRef<{ owner?: string; id?: string }>({});
  const createdCallback = useRef(onCreated); createdCallback.current = onCreated;
  const update = (patch: Partial<View>) => { current.current = { ...current.current, ...patch }; setView(current.current); };
  const live = (signal: AbortSignal) => !signal.aborted;
  const confirmAdmission = (turnId: string) => {
    const acknowledge = admissionCallback.current;
    admissionCallback.current = null;
    acknowledge?.(turnId);
  };

  async function read(id: string, signal: AbortSignal, turnId?: string) {
    let cursor: string | undefined;
    let page: ConversationPage;
    let messages: AiMessage[] = [];
    for (let count = 0; count < 3; count++) {
      page = await aiV3Api.get(id, { cursor, turn_id: turnId, limit: 100 }, signal);
      signal.throwIfAborted();
      messages = orderedMessages(messages, page.messages);
      if (!page.next_cursor) {
        update({ conversation: page, messages: turnId ? orderedMessages(current.current.messages, messages) : messages });
        return { ...page, messages };
      }
      if (page.next_cursor === cursor) throw new Error('Conversation pagination did not advance.');
      cursor = page.next_cursor;
    }
    throw new Error('Conversation history exceeded the supported bound.');
  }
  function finish(page: ConversationPage, turnId: string) {
    const origin = page.messages.find(m => m.role === 'user' && m.id === turnId);
    if (!origin || origin.status === 'processing') return false;
    const assistant = page.messages.find(m => m.role === 'assistant' && m.turn_id === turnId);
    const stillProcessing = page.messages.some(m => m.role === 'user' && m.status === 'processing');
    const sentText = pending.current?.text;
    pending.current = null;
    if (!stillProcessing) rejected.current = null;
    update({ phase: stillProcessing ? 'processing' : origin.status === 'completed' ? 'idle' : 'error',
      ...(!stillProcessing ? { freshness: 'confirmed' as const } : {}),
      draft: origin.status === 'completed' && acknowledgedTurn.current === turnId && current.current.draft.trim() === sentText ? '' : current.current.draft,
      turn: { conversation_id: page.id, turn_id: turnId, status: origin.status!, error_code: origin.error_code, response: assistant?.response ?? null },
      notice: origin.status === 'completed' ? '' : 'This saved turn did not complete. It will not be automatically resent. You may send a new message explicitly.',
      errorCode: origin.error_code ?? '' });
    return true;
  }
  async function poll(id: string, turnId: string, signal: AbortSignal) {
    update({ phase: 'processing' });
    for (let count = 0; count < POLL_LIMIT; count++) {
      await waitForPoll(signal);
      const page = await read(id, signal, turnId);
      const origin = page.messages.find(m => m.id === turnId && m.role === 'user');
      if (origin && origin.status !== 'processing') {
        await recover(id, signal, turnId);
        return;
      }
    }
    update({ phase: 'uncertain', notice: 'Processing is taking longer than expected. Reload saved state; your message will not be sent again automatically.' });
  }
  async function recover(id: string, signal: AbortSignal, turnId?: string) {
    if (!pending.current) update({ freshness: 'unconfirmed' });
    const page = await read(id, signal);
    const finished = turnId ? finish(page, turnId) : false;
    const active = page.messages.find(m => m.role === 'user' && m.status === 'processing');
    if (active) {
      // A full read does not expose client_request_id. Never infer ownership of
      // an uncertain send from text equality or an unrelated active turn.
      if (!pending.current || turnId === active.id) {
        if (!pending.current) update({ freshness: 'unconfirmed' });
        update({ turn: { conversation_id: id, turn_id: active.id, status: 'processing', error_code: null, response: null } });
        await poll(id, active.id, signal);
        return;
      }
    }
    if (finished && !active) return;
    // Release recovery protection only after the complete read has been assessed;
    // a page containing a processing turn must never briefly become sendable.
    rejected.current = null;
    update({ phase: pending.current ? 'uncertain' : 'idle', freshness: 'confirmed' });
  }

  useEffect(() => {
    const handoff = route.current.owner === owner && !route.current.id && routeId === localId.current && Boolean(routeId);
    route.current = { owner, id: routeId };
    if (handoff) return;
    controller.current.abort(); controller.current = new AbortController();
    busy.current = false; pending.current = null; admissionCallback.current = null; rejected.current = null; creation.current = null; acknowledgedTurn.current = null; localId.current = routeId;
    update(empty(owner));
    if (!owner || !routeId) return;
    const signal = controller.current.signal;
    busy.current = true; update({ phase: 'loading', recoveryAvailable: true });
    void recover(routeId, signal).catch(error => { if (live(signal)) { const e = safeError(error); update({ phase: 'error', notice: e.message, errorCode: e.code }); } })
      .finally(() => { if (live(signal)) busy.current = false; });
    // Route/account identity alone determines when private state is discarded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, routeId]);
  useEffect(() => () => controller.current.abort(), []);
  useEffect(() => {
    if (view.cooldownUntil <= Date.now()) return;
    const timer = setTimeout(() => update({ cooldownUntil: 0 }), view.cooldownUntil - Date.now());
    return () => clearTimeout(timer);
  }, [view.cooldownUntil]);

  async function perform(text?: string, context?: AiContext | null, onAdmitted?: (turnId: string) => void, pricing?: {selection?: SubmitMessageInput['pricing_selection'];version?:SubmitMessageInput['pricing_response_version']}) {
    if (!owner || busy.current || current.current.freshness === 'unconfirmed' || rejected.current || current.current.cooldownUntil > Date.now() || (routeId && !current.current.conversation)) return;
    if (text !== undefined && (pending.current || !text.trim() || text.trim().length > 2000 || ['loading', 'processing', 'sending', 'uncertain'].includes(current.current.phase))) return;
    if (text === undefined && !pending.current && !creation.current) return;
    busy.current = true;
    const signal = controller.current.signal;
    let delivered = false;
    update({ phase: 'sending', notice: '', errorCode: '', ...(text !== undefined ? { draft: text, turn: null } : {}) });
    if (text !== undefined) { acknowledgedTurn.current = null; admissionCallback.current = onAdmitted ?? null; }
    try {
      if (!localId.current) {
        creation.current ??= { client_request_id: crypto.randomUUID(), locale: navigator.language || null, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || null };
        // Preserve the first user action even if the create response is lost.
        if (!pending.current) pending.current = { client_request_id: crypto.randomUUID(), expected_revision: 0, text: text!.trim(), context: structuredClone(context ?? null),
          ...(pricing?{pricing_response_version:pricing.version??'pricing-product-v1',...(pricing.selection?{pricing_selection:structuredClone(pricing.selection)}:{})}:{}) };
        const conversation = await aiV3Api.create(creation.current, signal);
        signal.throwIfAborted(); localId.current = conversation.id;
        update({ conversation, recoveryAvailable: true });
        pending.current.expected_revision = conversation.state_revision;
        creation.current = null;
        // Canonicalize immediately, before the first message request can remain
        // in flight. The same-ID route handoff above preserves this receipt.
        createdCallback.current?.(conversation.id);
      }
      pending.current ??= { client_request_id: crypto.randomUUID(), expected_revision: current.current.conversation!.state_revision, text: text!.trim(), context: structuredClone(context ?? null),
        ...(pricing?{pricing_response_version:pricing.version??'pricing-product-v1',...(pricing.selection?{pricing_selection:structuredClone(pricing.selection)}:{})}:{}) };
      const result = await aiV3Api.submit(localId.current!, pending.current, signal);
      signal.throwIfAborted();
      delivered = true;
      acknowledgedTurn.current = result.turn_id;
      confirmAdmission(result.turn_id);
      update({ turn: result });
      if (result.status === 'processing') {
        update({ draft: '' });
        await poll(result.conversation_id, result.turn_id, signal);
      } else {
        const page = await read(result.conversation_id, signal);
        if (!finish(page, result.turn_id)) {
          update({ phase: 'uncertain', notice: 'Reload saved state to confirm this turn before continuing.' });
        }
      }
    } catch (error) {
      if (!live(signal)) return;
      const e = safeError(error);
      const unadmittedConflict = !delivered && ['STATE_CONFLICT', 'IDEMPOTENCY_CONFLICT', 'TURN_IN_PROGRESS'].includes(e.code) && !e.turnId;
      const requiresRecovery = unadmittedConflict || e.code === 'STATE_CONFLICT';
      const rejectedBeforeAdmission = !delivered && !e.turnId && (e.code === 'INVALID_AI_INPUT' || error instanceof ApiError && [401, 403, 404, 429].includes(error.status ?? 0));
      if (unadmittedConflict) { rejected.current = pending.current; pending.current = null; }
      if (rejectedBeforeAdmission) { pending.current = null; creation.current = null; }
      if (unadmittedConflict || rejectedBeforeAdmission) admissionCallback.current = null;
      update({ phase: pending.current ? 'uncertain' : 'error', notice: e.message, errorCode: e.code,
        ...(requiresRecovery ? { freshness: 'unconfirmed' as const } : {}),
        cooldownUntil: error instanceof ApiError && error.status === 429 ? Date.now() + Math.max(1000, e.retryAfterMs || 60000) : 0 });
      if (e.turnId && localId.current) { acknowledgedTurn.current = e.turnId; confirmAdmission(e.turnId); update({ turn: { conversation_id: localId.current, turn_id: e.turnId, status: 'processing', error_code: e.code, response: null } }); }
      if (localId.current) {
        try {
          await recover(localId.current, signal, e.turnId ?? current.current.turn?.turn_id);
          if (live(signal) && unadmittedConflict && current.current.phase === 'idle') update({ notice: RECOVERY_SUCCEEDED, errorCode: '' });
        } catch (recoveryError) {
          if (live(signal)) update({ phase: pending.current ? 'uncertain' : 'error',
            ...(requiresRecovery ? { freshness: 'unconfirmed' as const, notice: RECOVERY_FAILED } : recoveryError instanceof AiV3ProtocolError ? { notice: recoveryError.message, errorCode: 'FRONTEND_PROTOCOL_ERROR' } : {}) });
        }
      }
    } finally { if (live(signal)) busy.current = false; }
  }
  async function reload() {
    if (busy.current || !localId.current) return;
    busy.current = true; const signal = controller.current.signal;
    const required = current.current.freshness === 'unconfirmed';
    update({ phase: 'loading' });
    try {
      await recover(localId.current, signal, current.current.turn?.turn_id);
      if (live(signal) && required && current.current.phase === 'idle') update({ notice: RECOVERY_SUCCEEDED, errorCode: '' });
    } catch (error) { if (live(signal)) { const e = safeError(error); update({ phase: pending.current ? 'uncertain' : 'error', notice: required ? RECOVERY_FAILED : e.message, errorCode: e.code,
      ...(required ? { freshness: 'unconfirmed' as const } : {}) }); } }
    finally { if (live(signal)) busy.current = false; }
  }
  async function remove() {
    if (busy.current || !localId.current || pending.current) return false;
    busy.current = true; const signal = controller.current.signal;
    try { await aiV3Api.remove(localId.current, signal); signal.throwIfAborted(); localId.current = undefined; update(empty(owner)); return true; }
    catch (error) { if (live(signal)) { const e = safeError(error); update({ notice: e.message, errorCode: e.code }); } return false; }
    finally { if (live(signal)) busy.current = false; }
  }
  const visible = view.owner === owner ? view : empty(owner);
  const lastAssistant = [...visible.messages].reverse().find(m => m.role === 'assistant' && m.response);
  const response: PublicResponse | null = visible.turn?.response ?? lastAssistant?.response ?? null;
  return { ...visible, response,
    canSend: Boolean(owner) && visible.freshness !== 'unconfirmed' && !rejected.current && (!routeId || Boolean(visible.conversation)) && !pending.current && !['loading', 'sending', 'processing', 'uncertain'].includes(visible.phase) && visible.cooldownUntil <= Date.now(),
    canRetry: visible.freshness !== 'unconfirmed' && visible.phase === 'uncertain' && Boolean(pending.current) && visible.cooldownUntil <= Date.now(),
    setDraft: (draft: string) => update({ draft }),
    send: (text: string, context?: AiContext | null, onAdmitted?: (turnId: string) => void, pricing?: {selection?: SubmitMessageInput['pricing_selection'];version?:SubmitMessageInput['pricing_response_version']}) => perform(text, context, onAdmitted, pricing),
    retry: () => perform(), reload, remove,
    startNew: () => { controller.current.abort(); controller.current = new AbortController(); busy.current = false; pending.current = null; admissionCallback.current = null; rejected.current = null; creation.current = null; acknowledgedTurn.current = null; localId.current = undefined; update(empty(owner)); },
  };
}
export type AiConversationController = ReturnType<typeof useAiConversation>;
