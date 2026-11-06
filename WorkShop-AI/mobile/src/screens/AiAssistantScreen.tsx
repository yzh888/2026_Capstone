import { router, useLocalSearchParams, Redirect } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { ActivityIndicator, Alert, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useAiConversation } from '../hooks/useAiConversation';
import { usePricingCapability } from '../hooks/usePricingCapability';
import { aiV3Api } from '../api/aiV3';
import { locationConfirmationText } from '../api/aiV3Protocol';
import { recentConversationEntries, rememberConversation, rememberConversationTitle } from '../storage/aiRecent';
import { colors, spacing } from '../theme';
import { Action, AiReply as Reply } from '../components/assistant/AiReply';
import { AssistantDrawer, type RecentConversationEntry } from '../components/assistant/AssistantDrawer';
import { canSelectPricingPackage } from '../components/assistant/PricingAnalysisView';
import { LocationAutocomplete } from '../components/search/LocationAutocomplete';
import { scheduleErrorMessage } from '../components/assistant/responseText';
import { styles } from '../components/assistant/styles';
import { assistantSchedule } from '../utils/assistantSchedule';
import { userMessageText, type UserMessage } from '../utils/errors';
import { formatDateTime, formatTime } from '../utils/format';
import { parsePricingHandoff } from '../utils/pricingHandoff';
import type { SearchLocation } from '../types/search';

function serviceTimeSummary(date: string, start: string, end: string, timezone: string, savedStarts?: string | null, savedEnds?: string | null, savedTimezone?: string | null) {
  const draftTime = start && end ? `${start}–${end}` : start || end;
  const draft = [date, draftTime, timezone].filter(Boolean).join(' · ');
  if (draft) return draft;
  if (!savedStarts || !savedEnds) return '';
  try {
    const options = savedTimezone ? { timeZone: savedTimezone } : {};
    return `${formatDateTime(savedStarts, options)}–${formatTime(savedEnds, options)}${savedTimezone ? ` · ${savedTimezone}` : ''}`;
  } catch {
    return `${savedStarts}–${savedEnds}${savedTimezone ? ` · ${savedTimezone}` : ''}`;
  }
}

function Chat({ owner }: { owner: string }) {
  const { t, i18n } = useTranslation();
  const params = useLocalSearchParams<{ conversationId?: string | string[]; pricingQuoteId?: string | string[]; pricingCategoryId?: string | string[]; pricingLocationId?: string | string[] }>();
  const conversationId = Array.isArray(params.conversationId) ? params.conversationId[0] : params.conversationId;
  const createdRoute = useRef<string | null>(null);
  const c = useAiConversation(conversationId, id => { createdRoute.current = id; router.setParams({ conversationId: id }); });
  const setConversationDraft = c.setDraft;
  const pricing = usePricingCapability();
  const handoff = !conversationId ? parsePricingHandoff({
    pricingQuoteId: Array.isArray(params.pricingQuoteId) ? params.pricingQuoteId[0] : params.pricingQuoteId,
    pricingCategoryId: Array.isArray(params.pricingCategoryId) ? params.pricingCategoryId[0] : params.pricingCategoryId,
    pricingLocationId: Array.isArray(params.pricingLocationId) ? params.pricingLocationId[0] : params.pricingLocationId,
  }) : null;
  const handoffState = useRef<{ key: string | null; consumed: boolean }>({ key: null, consumed: false });
  if (handoffState.current.key !== handoff?.key) handoffState.current = { key: handoff?.key ?? null, consumed: false };
  const handoffPending = Boolean(handoff && !handoffState.current.consumed);
  const [recents, setRecents] = useState<RecentConversationEntry[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [recentsLoading, setRecentsLoading] = useState(false);
  const recentsRequest = useRef(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [location, setLocation] = useState<SearchLocation | null>(null);
  const [includeLocation, setIncludeLocation] = useState(false);
  const [showLocation, setShowLocation] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [date, setDate] = useState(''), [start, setStart] = useState(''), [end, setEnd] = useState(''), [timezone, setTimezone] = useState('');
  const scheduleFields = [
    { id: 'date', label: t('assistant.mobile.scheduleDate'), value: date, onChange: setDate },
    { id: 'start', label: t('assistant.mobile.scheduleStart'), value: start, onChange: setStart },
    { id: 'end', label: t('assistant.mobile.scheduleEnd'), value: end, onChange: setEnd },
    { id: 'timezone', label: t('assistant.mobile.scheduleTimezone'), value: timezone, onChange: setTimezone },
  ];
  const [scheduleError, setScheduleError] = useState<UserMessage | null>(null);
  const restoreLocationDraft = useRef<{ text: string; sent: string } | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const scroll = useRef<ScrollView>(null);
  const followBottom = useRef(true);
  const lastMessage = c.messages[c.messages.length - 1];
  // Follow conversation updates, not keyboard, location-list or composer resizing.
  useEffect(() => {
    if (!followBottom.current) return;
    const frame = requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [c.messages.length, lastMessage?.id, lastMessage?.status, c.turn?.response, c.phase]);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  useEffect(() => {
    if (handoffPending && !c.draft) c.setDraft(t('assistant.pricing.quoteDraft'));
  }, [c, handoffPending, t]);
  const resetComposerDetails = useCallback(() => {
    setLocation(null); setIncludeLocation(false); setShowLocation(false);
    setDate(''); setStart(''); setEnd(''); setTimezone(''); setShowSchedule(false); setScheduleError(null);
  }, []);
  useEffect(() => {
    if (!conversationId || createdRoute.current === conversationId) { createdRoute.current = null; return; }
    resetComposerDetails();
  }, [conversationId, resetComposerDetails]);
  const refreshRecents = useCallback(async (hydrate = false) => {
    const request = ++recentsRequest.current;
    setRecentsLoading(true);
    let entries = await recentConversationEntries(owner);
    if (request !== recentsRequest.current) return;
    setRecents(entries);
    if (hydrate) {
      const missing = entries.filter(entry => !entry.updatedAt);
      let next = 0;
      const worker = async () => {
        while (next < missing.length && request === recentsRequest.current) {
          const entry = missing[next++];
          try {
            const page = await aiV3Api.get(entry.id, { limit: 1 });
            if (request === recentsRequest.current && page.id === entry.id) await rememberConversation(owner, entry.id, false, page.updated_at);
          } catch { /* Keep a device entry when server metadata cannot be loaded. */ }
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, missing.length) }, worker));
      entries = await recentConversationEntries(owner);
    }
    if (request === recentsRequest.current) { setRecents(entries); setRecentsLoading(false); }
  }, [owner]);
  const openRecents = () => { setDrawerOpen(true); void refreshRecents(true); };
  const startNew = useCallback(() => {
    c.startNew(); resetComposerDetails(); setMenuOpen(false); setDrawerOpen(false);
    handoffState.current = { key: null, consumed: false };
    router.setParams({ conversationId: undefined, pricingQuoteId: undefined, pricingCategoryId: undefined, pricingLocationId: undefined });
  }, [c, resetComposerDetails]);
  const firstRequest = c.messages.find(message => message.role === 'user' && message.text?.trim())?.text?.trim() ?? null;
  useEffect(() => {
    if (!c.conversation?.id || !firstRequest) return;
    void rememberConversationTitle(owner, c.conversation.id, firstRequest).then(() => refreshRecents());
  }, [c.conversation?.id, firstRequest, owner, refreshRecents]);
  const currentTitle = firstRequest || recents.find(entry => entry.id === conversationId)?.title || (conversationId ? t('assistant.page.savedRequest') : t('assistant.page.newChatTitle'));
  const selectConversation = (id: string) => { setDrawerOpen(false); resetComposerDetails(); router.setParams({ conversationId: id, pricingQuoteId: undefined, pricingCategoryId: undefined, pricingLocationId: undefined }); };
  const deleteConversation = () => {
    if (!c.conversation || locked) return;
    setMenuOpen(false);
    Alert.alert(t('assistant.page.deleteConfirmTitle'), t('assistant.page.deleteConfirmBody'), [
      { text: t('assistant.page.cancel'), style: 'cancel' },
      { text: t('assistant.page.deleteConfirm'), style: 'destructive', onPress: () => { void (async () => {
        const removed = await c.remove();
        if (removed) { resetComposerDetails(); router.setParams({ conversationId: undefined }); await refreshRecents(); }
      })(); } },
    ]);
  };
  const activeResponse = c.turn?.response ?? [...c.messages].reverse().find(message => message.role === 'assistant' && message.response)?.response;
  const askingLocation = activeResponse?.status === 'clarification' && Boolean(activeResponse.clarification?.missing_fields.includes('location_ref'));
  const savedLocation = c.conversation?.task_state.metadata.location;
  const savedLocationText = savedLocation ? [savedLocation.district, savedLocation.city, savedLocation.country_code].filter(Boolean).join(', ') : '';
  const locationContext = location && includeLocation ? { location: { latitude: location.latitude, longitude: location.longitude, label: location.label.slice(0, 160), precision: 'area_centre' as const } } : null;
  const send = () => {
    if (!c.canSend) return;
    if (handoffPending && pricing.status !== 'available') return;
    try {
      const schedule = assistantSchedule(date, start, end, timezone, Boolean(c.conversation?.task_state.starts_at));
      setScheduleError(null); followBottom.current = true;
      const context = handoffPending && handoff ? { ...handoff.context, ...locationContext, ...(schedule ?? {}) }
        : locationContext || schedule ? { ...locationContext, ...(schedule ?? {}) } : null;
      const admitted = handoffPending ? () => {
        handoffState.current.consumed = true;
        router.setParams({ pricingQuoteId: undefined, pricingCategoryId: undefined, pricingLocationId: undefined });
        setIncludeLocation(false);
      } : includeLocation ? () => setIncludeLocation(false) : undefined;
      void c.send(c.draft, context, admitted, pricing.status === 'available' ? {
        version: pricing.capability.response_version,
        ...(handoffPending && handoff ? { selection: handoff.selection } : {}),
      } : undefined);
    } catch (error) { setScheduleError(scheduleErrorMessage(error)); }
  };
  const confirmLocation = () => {
    if (!location || !c.canSend) return;
    setIncludeLocation(true); setShowLocation(false); setScheduleError(null);
    if (!askingLocation) return;
    const typed = c.draft;
    const phrase = i18n.resolvedLanguage?.startsWith('tr') ? locationConfirmationText.tr : locationConfirmationText.en;
    restoreLocationDraft.current = { text: typed, sent: phrase };
    void c.send(phrase, { location: { latitude: location.latitude, longitude: location.longitude, label: location.label.slice(0, 160), precision: 'area_centre' } }, () => {
      setIncludeLocation(false);
    }, pricing.status === 'available' ? { version: pricing.capability.response_version } : undefined);
  };
  useEffect(() => {
    const kept = restoreLocationDraft.current;
    if (!kept || ['loading', 'sending', 'processing'].includes(c.phase)) return;
    restoreLocationDraft.current = null;
    if (!c.draft || c.draft === kept.sent) setConversationDraft(kept.text);
  }, [c.draft, c.phase, setConversationDraft]);
  const sendPackage = (packageId: string) => {
    if (!c.canSend || pricing.status !== 'available') return;
    followBottom.current = true;
    void c.send('Compare this service price with comparable local listings.', null, undefined,
      { version: pricing.capability.response_version, selection: { package_id: packageId } });
  };
  const locked = ['loading', 'sending', 'processing'].includes(c.phase);
  const latest = [...c.messages].reverse().find(message => message.role === 'assistant');
  const replay = c.messages.some(message => message.role === 'assistant' && message.turn_id === c.turn?.turn_id);
  const isNew = !c.conversation && !c.messages.length && !c.turn && ['empty', 'idle'].includes(c.phase);
  const authority = c.conversation?.task_state.metadata.location_authority;
  const scheduleSummary = serviceTimeSummary(date, start, end, timezone, c.conversation?.task_state.starts_at, c.conversation?.task_state.ends_at, c.conversation?.task_state.timezone);
  const incompleteMessage = [...c.messages].reverse().find(message => message.role === 'user' && (message.status === 'failed' || message.status === 'interrupted'));
  const noticeKey = c.notice && 'key' in c.notice ? c.notice.key : null;
  const showNotice = Boolean(c.notice) && !(noticeKey === 'assistant.notices.turnNotCompleted' && incompleteMessage);
  const cooldownActive = c.cooldownUntil > Date.now();
  const needsRecovery = !locked && c.recoveryAvailable && (c.phase === 'error' || c.phase === 'uncertain' || showNotice);
  const showStatus = showNotice || cooldownActive || c.canRetry || needsRecovery || c.phase === 'error';
  return <SafeAreaView edges={['top']} style={styles.safe}>
    {/* Android uses the native adjustResize window; only iOS needs extra avoidance. */}
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[
        styles.safe,
        { marginBottom: keyboardVisible ? 0 : tabBarHeight + Math.max(insets.bottom, spacing.sm) },
      ]}>
      <View style={styles.topbar}>
        <Pressable accessibilityLabel={t('assistant.page.openConversations')} accessibilityRole="button" onPress={openRecents} style={styles.iconButton}><MaterialIcons color={colors.text} name="menu" size={24} /></Pressable>
        <Text accessibilityRole="header" numberOfLines={1} style={styles.topbarTitle}>{currentTitle}</Text>
        {c.conversation ? <Pressable accessibilityLabel={t('assistant.page.actions')} accessibilityRole="button" onPress={() => setMenuOpen(value => !value)} style={styles.iconButton}><MaterialIcons color={colors.text} name="more-vert" size={24} /></Pressable> : null}
        {menuOpen && c.conversation ? <View style={styles.menu}><Pressable accessibilityRole="button" disabled={locked} onPress={deleteConversation} style={styles.dangerButton}><Text style={styles.dangerText}>{t('assistant.page.deleteConversation')}</Text></Pressable></View> : null}
      </View>
      <AssistantDrawer visible={drawerOpen} currentId={conversationId} entries={recents} loading={recentsLoading} onClose={() => setDrawerOpen(false)} onNew={startNew} onSelect={selectConversation} />
      <ScrollView ref={scroll} style={styles.conversationScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} onScroll={event => { const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent; followBottom.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 100; }} scrollEventThrottle={100} >
        {pricing.status === 'available' ? <View accessibilityLiveRegion="polite" style={[styles.environmentBanner, pricing.capability.environment === 'synthetic_development_only' && styles.environmentWarning]}>
          <Text style={styles.muted}>{pricing.capability.environment === 'synthetic_development_only' ? t('assistant.pricing.syntheticBanner') : t('assistant.pricing.pilotBanner')}</Text>
        </View> : null}
        {handoffPending && pricing.status !== 'available' ? <View accessibilityLiveRegion="polite" style={styles.statusBanner}>
          <Text style={styles.text}>{t('assistant.pricing.handoffWaiting')}</Text>
          {pricing.status === 'request_failed' ? <Action onPress={pricing.retry}>{t('assistant.pricing.retryCapability')}</Action> : null}
        </View> : null}
        {isNew ? <View style={styles.start}>
          <Text style={styles.title}>{t('assistant.start.title')}</Text><Text style={styles.text}>{t('assistant.start.subtitle')}</Text>
          <Text style={styles.startLabel}>{t('assistant.start.tryAsking')}</Text>
          {(['cleaning', 'electrician'] as const).map(key => <Pressable accessibilityRole="button" disabled={!c.canSend || handoffPending} key={key} onPress={() => c.setDraft(t(`assistant.start.${key}.text`))} style={styles.shortcut}>
            <Text style={styles.heading}>{t(`assistant.start.${key}.label`)}</Text><Text style={styles.buttonText}>{t('assistant.start.useExample')}</Text>
          </Pressable>)}
          <Text style={styles.muted}>{t('assistant.start.orBrowse')}</Text><Action onPress={() => router.push('/(tabs)/search')}>{t('assistant.conversation.browse')}</Action>
        </View> : null}
        {c.conversation?.task_state.problem_description ? <View style={styles.requestSummary}><Text style={styles.requestSummaryLabel}>{t('assistant.conversation.currentRequestLabel')}</Text><Text numberOfLines={3} style={styles.text}>{c.conversation.task_state.problem_description}</Text></View> : null}
        {c.messages.map(message => <View key={message.id} style={[styles.bubble, message.role === 'user' && styles.userBubble]}>{message.role === 'user' ? <><Text selectable style={styles.text}>{message.text}</Text>{message.status !== 'completed' && <Text style={styles.muted}>{message.status === 'processing' ? t('assistant.mobile.processing') : t('assistant.conversation.turnIncomplete')}</Text>}</> : message.response ? <>
          {message.response.status !== 'recommendations' && message.response.status !== 'pricing_analysis' ? <Text style={styles.speaker}>{t('assistant.conversation.assistantName')}</Text> : null}
          <Reply response={message.response} active={message.response.status === 'pricing_analysis' ? canSelectPricingPackage(c.conversation, message.response) : message.id === latest?.id} disabled={!c.canSend || pricing.status !== 'available' && message.response.status === 'pricing_analysis'} historical={message.historical === true || message.authoritative === false} answer={c.setDraft} onPackage={sendPackage} conversationId={c.conversation?.id ?? conversationId} />
        </> : null}</View>)}
        {c.turn?.response && !replay ? <View style={styles.bubble}>
          {c.turn.response.status !== 'recommendations' && c.turn.response.status !== 'pricing_analysis' ? <Text style={styles.speaker}>{t('assistant.conversation.assistantName')}</Text> : null}
          <Reply response={c.turn.response} active={c.turn.response.status === 'pricing_analysis' ? canSelectPricingPackage(c.conversation, c.turn.response) : true} disabled={!c.canSend || pricing.status !== 'available' && c.turn.response.status === 'pricing_analysis'} answer={c.setDraft} onPackage={sendPackage} conversationId={c.conversation?.id ?? conversationId} />
        </View> : null}
        {locked && <View accessibilityLiveRegion="polite" style={styles.row}><ActivityIndicator color={colors.primary} /><Text style={styles.text}>{c.phase === 'loading' ? t('assistant.conversation.loadingSaved') : c.phase === 'processing' ? t('assistant.conversation.processing') : t('assistant.conversation.sending')}</Text></View>}
        {c.nextCursor && <><Text style={styles.muted}>{t('assistant.conversation.moreAvailable')}</Text><Action disabled={locked || c.cooldownUntil > Date.now()} onPress={() => { void c.loadMore(); }}>{t('assistant.conversation.loadMore')}</Action></>}
        {showStatus ? <View accessibilityLiveRegion="polite" style={styles.statusBanner}>
          {showNotice && c.notice ? <Text accessibilityRole="alert" style={styles.text}>{userMessageText(c.notice)}</Text> : null}
          {cooldownActive ? <Text style={styles.muted}>{t('assistant.conversation.cooldown', { time: formatTime(c.cooldownUntil, { second: '2-digit' }) })}</Text> : null}
          <View style={styles.row}>{c.canRetry ? <Action onPress={() => { void c.retry(); }}>{t('assistant.conversation.retry')}</Action> : null}{needsRecovery ? <Action disabled={cooldownActive} onPress={() => { void c.reload(); }}>{t('assistant.conversation.reload')}</Action> : null}{c.phase === 'error' ? <Action onPress={() => router.push('/(tabs)/search')}>{t('assistant.conversation.browse')}</Action> : null}</View>
        </View> : null}
        {scheduleError && <Text accessibilityRole="alert" style={styles.notice}>{userMessageText(scheduleError)}</Text>}
      </ScrollView>
      <View style={styles.composer}>
        {showLocation ? <View style={styles.card}><Text style={styles.heading}>{t('assistant.mobile.serviceLocation')}</Text><LocationAutocomplete value={location} onChange={value => { setLocation(value); setIncludeLocation(false); }} />
          <Text style={styles.muted}>{t('assistant.conversation.locationHint')}</Text>{location ? <Action onPress={confirmLocation}>{t('assistant.mobile.useLocation')}</Action> : null}</View> : null}
        {showSchedule ? <View style={styles.card}>{scheduleFields.map(field => <View key={field.id}><Text style={styles.muted}>{field.label}</Text><TextInput accessibilityLabel={field.label} value={field.value} onChangeText={field.onChange} editable={c.canSend} autoCapitalize="none" style={styles.input} /></View>)}<Text style={styles.muted}>{t('assistant.mobile.scheduleHint')}</Text></View> : null}
        <View style={styles.chips}>
          <Pressable accessibilityRole="button" onPress={() => setShowLocation(value => !value)} style={[styles.chip, includeLocation && styles.pendingChip]}><MaterialIcons color={colors.primary} name="location-on" size={18} /><Text numberOfLines={1} style={styles.buttonText}>{location?.label || savedLocationText || t('assistant.mobile.addLocation')}</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => setShowSchedule(value => !value)} style={styles.chip}><MaterialIcons color={colors.primary} name="schedule" size={18} /><Text numberOfLines={1} style={styles.buttonText}>{scheduleSummary || t('assistant.mobile.addServiceTime')}</Text></Pressable>
          {savedLocation && authority && authority.status !== 'active' ? <Text style={styles.muted}>{t(`assistant.mobile.locationAuthority.${authority.status}`)}</Text> : null}
        </View>
        <TextInput accessibilityLabel={t('assistant.conversation.input')} multiline maxLength={2000} value={c.draft} onChangeText={c.setDraft} editable={!locked && c.phase !== 'uncertain'} placeholder={t('assistant.mobile.placeholder')} style={[styles.input, styles.messageInput]} />
        <View style={styles.composerFooter}>
          {c.draft.length >= 1800 ? <Text style={styles.muted}>{t('assistant.conversation.characterCount', { length: c.draft.length })}</Text> : null}
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: !c.canSend || !c.draft.trim() || handoffPending && pricing.status !== 'available' }} disabled={!c.canSend || !c.draft.trim() || handoffPending && pricing.status !== 'available'} onPress={send} style={[styles.sendButton, (!c.canSend || !c.draft.trim() || handoffPending && pricing.status !== 'available') && styles.sendButtonDisabled]}><Text style={styles.sendButtonText}>{t('assistant.conversation.send')}</Text></Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
export default function AiAssistantScreen() {
  const { user } = useAuth();
  if (!user?.roles.includes('customer') || user.roles.includes('provider')) return <Redirect href="/" />;
  return <Chat key={user.id} owner={user.id} />;
}
