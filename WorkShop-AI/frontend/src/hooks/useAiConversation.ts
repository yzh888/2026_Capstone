import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthContext';
import { createConversationStore, displayedResponse } from './aiConversationStore';
import { rememberConversation } from '../storage/aiRecent';
import { formatLocale } from '../i18n';

export function useAiConversation(routeId?: string, onCreated?: (id: string) => void) {
  const { user } = useAuth();
  const owner = user?.id;
  const callback = useRef(onCreated);
  useEffect(() => { callback.current = onCreated; }, [onCreated]);
  const store = useMemo(() => createConversationStore({
    owner, uuid: () => crypto.randomUUID(), locale: () => formatLocale(),
    onCreated: id => callback.current?.(id),
    onRemember: (id, updatedAt) => { if (owner) rememberConversation(owner, id, false, updatedAt); },
    onForget: id => { if (owner) rememberConversation(owner, id, true); },
  }), [owner]);
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => { if (owner) void store.open(routeId); }, [store, owner, routeId]);
  useEffect(() => () => store.dispose(), [store]);
  const matches = store.matchesRoute(routeId);
  const visible = matches ? view : { ...view, conversation: null, messages: [], turn: null, notice: null, draft: '', errorCode: '', nextCursor: null, recoveryAvailable: false, phase: 'loading' as const };
  return { ...visible, response: displayedResponse(visible), canSend: Boolean(owner) && matches && store.canSend(), canRetry: Boolean(owner) && store.canRetry(),
    setDraft: store.setDraft, send: store.send, retry: () => store.send(), reload: () => store.reload(), loadMore: () => store.reload(true),
    remove: store.remove, startNew: store.startNew };
}
export type AiConversationController = ReturnType<typeof useAiConversation>;
