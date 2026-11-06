import { aiV3Api } from '../api/aiV3';
import { ApiError } from '../api/client';
import { AiV3ProtocolError } from '../api/aiV3Protocol';
import type { UserMessage } from '../utils/errors';
import type { AiContext, AiConversation, AiMessage, ConversationPage, CreateConversationInput, PublicResponse, SubmitMessageInput, TurnResult } from '../types/aiV3';

export type Phase = 'empty' | 'loading' | 'idle' | 'sending' | 'processing' | 'uncertain' | 'error';
export interface ConversationView {
  conversation: AiConversation | null; messages: AiMessage[]; phase: Phase;
  draft: string; notice: UserMessage | null; errorCode: string; turn: TurnResult | null;
  freshness: 'confirmed' | 'unconfirmed';
  cooldownUntil: number; nextCursor: string | null; recoveryAvailable: boolean;
}
const empty = (): ConversationView => ({ freshness: 'confirmed', conversation: null, messages: [], phase: 'empty', draft: '', notice: null, errorCode: '', turn: null, cooldownUntil: 0, nextCursor: null, recoveryAvailable: false });
export function mergeMessages(previous: AiMessage[], incoming: AiMessage[]) {
  const byId = new Map(previous.map(message => [message.id, message]));
  incoming.forEach(message => byId.set(message.id, message));
  return [...byId.values()].sort((a, b) => BigInt(a.sequence_no) < BigInt(b.sequence_no) ? -1 : BigInt(a.sequence_no) > BigInt(b.sequence_no) ? 1 : 0);
}
const knownErrors = ['AI_V3_DISABLED', 'AI_V3_NOT_READY', 'AI_V3_UNAVAILABLE', 'AI_V3_MODEL_UNAVAILABLE', 'AI_V3_TIMEOUT', 'AI_CONVERSATION_NOT_FOUND', 'FORBIDDEN',
  'STATE_CONFLICT', 'IDEMPOTENCY_CONFLICT', 'TURN_IN_PROGRESS', 'AI_RATE_LIMITED', 'RATE_LIMITED', 'INVALID_AI_INPUT'];
const statusErrors: Record<number, string> = { 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'AI_CONVERSATION_NOT_FOUND', 429: 'RATE_LIMITED' };
function failureMessage(error: unknown, code: string, status?: number | null): UserMessage {
  if (error instanceof AiV3ProtocolError) return { error };
  const known = knownErrors.includes(code) ? code : status ? statusErrors[status] : undefined;
  return { key: `assistant.errors.${known ?? 'unconfirmed'}` };
}
function failure(error: unknown) {
  const api = error instanceof ApiError ? error : null;
  const code = api?.code ?? (error instanceof AiV3ProtocolError ? 'FRONTEND_PROTOCOL_ERROR' : 'NETWORK_ERROR');
  const detail: unknown = api?.details?.details;
  const turnId = detail && typeof detail === 'object' && 'turn_id' in detail && typeof detail.turn_id === 'string' ? detail.turn_id : undefined;
  const status = api?.status;
  return { code, turnId,
    definite: Boolean(status && status < 500) || ['AI_V3_DISABLED', 'AI_V3_NOT_READY', 'AI_V3_INVALID_CONFIG'].includes(code),
    message: failureMessage(error, code, status),
    cooldown: status === 429 ? Math.max(1000, api?.retryAfterMs || 60_000) : 0,
  };
}
const accountCooldowns = new Map<string, number>();
interface Options {
  owner?: string;
  uuid: () => string;
  locale: () => string | null;
  onCreated: (id: string) => void;
  onRemember: (id: string, updatedAt: string) => void;
  onForget: (id: string) => void;
}
/** Platform-independent protocol controller. Mutations only run after explicit user actions. */
export function createConversationStore(options: Options) {
  for (const [owner, until] of accountCooldowns) if (until <= Date.now()) accountCooldowns.delete(owner);
  let view = { ...empty(), cooldownUntil: options.owner ? accountCooldowns.get(options.owner) ?? 0 : 0 };
  const listeners = new Set<() => void>();
  let abort = new AbortController();
  let busy = false;
  let id: string | undefined;
  let opened: string | undefined;
  let receipt: SubmitMessageInput | null = null;
  let creation: CreateConversationInput | null = null;
  let requireRecovery = false;
  let acknowledged: string | undefined;
  let admissionCallback: ((turnId: string) => void) | undefined;
  const confirmAdmission = (turnId: string) => { const callback=admissionCallback; admissionCallback=undefined; callback?.(turnId); };
  let cooldownTimer: ReturnType<typeof setTimeout> | undefined;
  const patch = (next: Partial<ConversationView>) => { view = { ...view, ...next }; listeners.forEach(listener => listener()); };
  const live = (signal: AbortSignal) => !signal.aborted && signal === abort.signal;
  const setCooldown = (duration: number) => {
    if (!duration) return;
    clearTimeout(cooldownTimer);
    const until = Date.now() + duration;
    if (options.owner) accountCooldowns.set(options.owner, until);
    patch({ cooldownUntil: until });
    cooldownTimer = setTimeout(() => { if (options.owner) accountCooldowns.delete(options.owner); patch({ cooldownUntil: 0 }); }, duration);
  };
  function showError(error: unknown, uncertain: boolean) {
    const e = failure(error);
    setCooldown(e.cooldown);
    patch({ phase: uncertain ? 'uncertain' : 'error', notice: e.message, errorCode: e.code });
    if (e.code === 'AI_CONVERSATION_NOT_FOUND' && id) options.onForget(id);
    return e;
  }
  if (view.cooldownUntil > Date.now()) setCooldown(view.cooldownUntil - Date.now());
  async function read(signal: AbortSignal, query: { cursor?: string; turn_id?: string } = {}, replace = false) {
    const page = await aiV3Api.get(id!, { ...query, limit: 100 }, signal);
    if (!live(signal)) throw new Error('Request superseded.');
    if (query.cursor && page.next_cursor === query.cursor) throw new Error('History pagination did not advance.');
    patch({ conversation: page, messages: mergeMessages(replace ? [] : view.messages, page.messages),
      ...(!query.turn_id ? { nextCursor: page.next_cursor } : {}), recoveryAvailable: true });
    options.onRemember(page.id, page.updated_at);
    return page;
  }
  function finish(page: ConversationPage, turnId: string) {
    const origin = page.messages.find(message => message.role === 'user' && message.id === turnId);
    if (!origin || origin.status === 'processing') return false;
    const response = page.messages.find(message => message.role === 'assistant' && message.turn_id === turnId)?.response ?? null;
    const sentText=receipt?.text;
    receipt = null; requireRecovery = false;
    patch({ freshness: 'confirmed', turn: { conversation_id: page.id, turn_id: turnId, status: origin.status!, error_code: origin.error_code, response },
      phase: origin.status === 'completed' ? 'idle' : 'error',
      draft: origin.status === 'completed' && acknowledged === turnId && view.draft.trim() === sentText ? '' : view.draft,
      notice: origin.status === 'completed' ? null : { key: 'assistant.notices.turnNotCompleted' }, errorCode: origin.error_code ?? '' });
    return true;
  }
  async function pause(ms: number, signal: AbortSignal) {
    await new Promise<void>((resolve, reject) => {
      const stop = () => { clearTimeout(timer); signal.removeEventListener('abort', stop); reject(new Error('Request cancelled.')); };
      const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
      signal.addEventListener('abort', stop, { once: true });
      if (signal.aborted) stop();
    });
  }
  async function poll(turnId: string, signal: AbortSignal) {
    requireRecovery=true;
    patch({ phase: 'processing', freshness:'unconfirmed' });
    for (let count = 0; count < 12; count++) {
      await pause(Math.min(2000 * 1.4 ** count, 8000), signal);
      const page = await read(signal, { turn_id: turnId });
      if (finish(page, turnId)) return;
    }
    patch({ phase: 'uncertain', notice: { key: 'assistant.notices.slowProcessing' } });
  }
  async function recover(signal: AbortSignal, append = false) {
    const page = await read(signal, append && view.nextCursor ? { cursor: view.nextCursor } : {}, !append);
    // A newer processing turn takes precedence over a completed historical one.
    const active = page.messages.find(message => message.role === 'user' && message.status === 'processing');
    if (active && !receipt) {
      patch({ turn: { conversation_id: page.id, turn_id: active.id, status: 'processing', error_code: null, response: null } });
      await poll(active.id, signal); return;
    }
    // Unknown deliveries require explicit idempotent replay; text equality is never evidence.
    if (view.turn?.turn_id) {
      const turnPage = page.messages.some(message => message.id === view.turn?.turn_id) ? page : await read(signal, { turn_id: view.turn.turn_id });
      if (finish(turnPage, view.turn.turn_id)) return;
      if (turnPage.messages.some(message => message.id === view.turn?.turn_id && message.status === 'processing')) {
        requireRecovery = false; await poll(view.turn.turn_id, signal); return;
      }
    }
    if (!page.next_cursor) requireRecovery = false;
    patch({ freshness: requireRecovery ? 'unconfirmed' : 'confirmed', phase: receipt ? 'uncertain' : 'idle', errorCode: '', notice: receipt ? { key: 'assistant.notices.deliveryUnconfirmed' } : null });
  }
  function reset(next?: string) {
    abort.abort(); abort = new AbortController();
    busy = false; id = next; receipt = null; creation = null; requireRecovery = false; acknowledged = undefined; admissionCallback=undefined;
    patch({ ...empty(), cooldownUntil: view.cooldownUntil });
  }
  const store = {
    getSnapshot: () => view,
    matchesRoute: (next?: string) => next === id || (!next && !opened),
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    canSend: () => !['AI_V3_DISABLED', 'AI_V3_NOT_READY', 'AI_CONVERSATION_NOT_FOUND', 'FORBIDDEN', 'ACCOUNT_INACTIVE'].includes(view.errorCode) && !busy && !receipt && !requireRecovery && view.cooldownUntil <= Date.now() && !view.nextCursor && !['loading', 'processing', 'uncertain', 'sending'].includes(view.phase) && (!opened || Boolean(view.conversation)),
    canRetry: () => !busy && Boolean(receipt || creation) && !requireRecovery && view.phase === 'uncertain' && view.cooldownUntil <= Date.now(),
    setDraft: (draft: string) => patch({ draft }),
    async open(next?: string) {
      if (next === id && view.conversation) { if (abort.signal.aborted) abort = new AbortController(); opened = next; return; }
      opened = next; reset(next);
      if (!next) return;
      if (view.cooldownUntil > Date.now()) { patch({ phase: 'error', recoveryAvailable: true, notice: { key: 'assistant.notices.cooldownReload' } }); return; }
      busy = true; const signal = abort.signal;
      patch({ phase: 'loading', freshness: 'unconfirmed', recoveryAvailable: true });
      try { await recover(signal); }
      catch (error) { if (live(signal)) showError(error, false); }
      finally { if (live(signal)) busy = false; patch({}); }
    },
    async send(text?: string, context?: AiContext | null, onAdmitted?: (turnId:string)=>void, pricing?: {selection?:SubmitMessageInput['pricing_selection'];version?:SubmitMessageInput['pricing_response_version']}) {
      if (text === undefined ? !store.canRetry() : !store.canSend() || !text.trim() || text.trim().length > 2000) return;
      busy = true; const signal = abort.signal;
      if (text !== undefined) {
        receipt = { client_request_id: options.uuid(), expected_revision: view.conversation?.state_revision ?? 0, text: text.trim(), context: context == null ? null : JSON.parse(JSON.stringify(context)) as AiContext,
          ...(pricing?{pricing_response_version:pricing.version??'pricing-product-v1',...(pricing.selection?{pricing_selection:structuredClone(pricing.selection)}:{})}:{}) };
        admissionCallback=onAdmitted;
        acknowledged = undefined;
      }
      patch({ phase: 'sending', freshness:'unconfirmed', notice: null, errorCode: '', ...(text !== undefined ? { draft: text, turn: null } : {}) });
      let admitted = false;
      try {
        if (!id) {
          creation ??= { client_request_id: options.uuid(), locale: options.locale(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || null };
          const conversation = await aiV3Api.create(creation, signal);
          if (!live(signal)) return;
          id = conversation.id; creation = null;
          // Initial receipt already carries revision zero. Exact retries never rewrite it.
          patch({ conversation, recoveryAvailable: true });
          options.onRemember(id, conversation.updated_at); options.onCreated(id);
        }
        const result = await aiV3Api.submit(id, receipt!, signal);
        if (!live(signal)) return;
        admitted = true; acknowledged = result.turn_id; confirmAdmission(result.turn_id);
        patch({ turn: result });
        if (result.status === 'processing') await poll(result.turn_id, signal);
        else {
          // POST has no committed conversation revision or saved message IDs: one targeted GET is necessary.
          const page = await read(signal, { turn_id: result.turn_id });
          if (!finish(page, result.turn_id)) patch({ phase: 'uncertain', notice: { key: 'assistant.notices.confirmTurn' } });
        }
      } catch (error) {
        if (!live(signal)) return;
        const e = failure(error);
        if (!admitted && !e.turnId && e.definite) {
          admissionCallback=undefined;
          receipt = null; creation = null;
          requireRecovery = ['STATE_CONFLICT', 'IDEMPOTENCY_CONFLICT', 'TURN_IN_PROGRESS'].includes(e.code);
        }
        if(requireRecovery)patch({freshness:'unconfirmed'});
        showError(error, Boolean(receipt));
        if (e.turnId && id) { acknowledged = e.turnId; confirmAdmission(e.turnId); patch({ turn: { conversation_id: id, turn_id: e.turnId, status: 'processing', error_code: e.code, response: null } }); }
        // No automatic replay or recovery reads after errors, permissions, disabled responses or 429.
      } finally { if (live(signal)) { busy = false; patch({}); } }
    },
    async reload(append = false) {
      if (busy || !id || view.cooldownUntil > Date.now() || append && !view.nextCursor) return;
      busy = true; const signal = abort.signal;
      patch({ phase: 'loading', notice: null });
      try { await recover(signal, append); }
      catch (error) { if (live(signal)) showError(error, Boolean(receipt)); }
      finally { if (live(signal)) { busy = false; patch({}); } }
    },
    async remove() {
      if (busy || !id || receipt || view.cooldownUntil > Date.now()) return false;
      busy = true; const signal = abort.signal;
      try { await aiV3Api.remove(id, signal); if (!live(signal)) return false; options.onForget(id); reset(); return true; }
      catch (error) { if (live(signal)) showError(error, false); return false; }
      finally { if (live(signal)) { busy = false; patch({}); } }
    },
    startNew: () => { opened = undefined; reset(); },
    suspend: () => {
      const interrupted = busy; abort.abort(); abort = new AbortController(); busy = false;
      if (interrupted) patch({ phase: 'uncertain', notice: { key: 'assistant.notices.paused' } });
    },
    dispose: () => { abort.abort(); clearTimeout(cooldownTimer); busy = false; },
  };
  return store;
}
export function displayedResponse(view: ConversationView): PublicResponse | null {
  return view.turn?.response ?? [...view.messages].reverse().find(message => message.role === 'assistant' && message.response)?.response ?? null;
}
