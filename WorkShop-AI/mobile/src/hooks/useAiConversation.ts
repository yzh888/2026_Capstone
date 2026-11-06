import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { uuid } from 'expo-modules-core';
import { useAuth } from '../context/AuthContext';
import { currentLanguage } from '../i18n';
import { createConversationStore, displayedResponse } from './aiConversationStore';
import { rememberConversation } from '../storage/aiRecent';

export function useAiConversation(routeId?: string, onCreated?: (id: string) => void) {
  const { user } = useAuth();
  const owner = user?.id;
  const callback = useRef(onCreated);
  useEffect(() => { callback.current = onCreated; }, [onCreated]);
  // The app language is read when a conversation is created, so changing it never recreates the store.
  const store = useMemo(() => createConversationStore({
    owner, uuid: () => uuid.v4(), locale: () => currentLanguage(),
    onCreated: id => callback.current?.(id),
    onRemember: (id, updatedAt) => { if (owner) void rememberConversation(owner, id, false, updatedAt); },
    onForget: id => { if (owner) void rememberConversation(owner, id, true); },
  }), [owner]);
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => { if (owner) void store.open(routeId); }, [store, owner, routeId]);
  useEffect(() => () => store.dispose(), [store]);
  useFocusEffect(useCallback(() => () => store.suspend(), [store]));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => { if (state !== 'active') store.suspend(); });
    return () => subscription.remove();
  }, [store]);
  const matches = store.matchesRoute(routeId);
  const visible = matches ? view : { ...view, conversation: null, messages: [], turn: null, notice: null, draft: '', errorCode: '', nextCursor: null, recoveryAvailable: false, phase: 'loading' as const };
  return { ...visible, response: displayedResponse(visible), canSend: Boolean(owner) && matches && store.canSend(), canRetry: Boolean(owner) && store.canRetry(),
    setDraft: store.setDraft, send: store.send, retry: () => store.send(), reload: () => store.reload(), loadMore: () => store.reload(true),
    remove: store.remove, startNew: store.startNew };
}
