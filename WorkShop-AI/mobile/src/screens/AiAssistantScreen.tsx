import { router, useLocalSearchParams, Redirect } from 'expo-router';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useAiConversation } from '../hooks/useAiConversation';
import { recentConversations } from '../storage/aiRecent';
import { colors, spacing } from '../theme';
import { Action, AiReply as Reply } from '../components/assistant/AiReply';
import { scheduleErrorMessage } from '../components/assistant/responseText';
import { styles } from '../components/assistant/styles';
import { assistantSchedule } from '../utils/assistantSchedule';
import { userMessageText, type UserMessage } from '../utils/errors';
import { formatTime } from '../utils/format';

function Chat({ owner }: { owner: string }) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ conversationId?: string | string[] }>();
  const conversationId = Array.isArray(params.conversationId) ? params.conversationId[0] : params.conversationId;
  const c = useAiConversation(conversationId, id => router.setParams({ conversationId: id }));
  const [recents, setRecents] = useState<string[]>([]);
  const [showRecents, setShowRecents] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [date, setDate] = useState(''), [start, setStart] = useState(''), [end, setEnd] = useState(''), [timezone, setTimezone] = useState('');
  const scheduleFields = [
    { id: 'date', label: t('assistant.mobile.scheduleDate'), value: date, onChange: setDate },
    { id: 'start', label: t('assistant.mobile.scheduleStart'), value: start, onChange: setStart },
    { id: 'end', label: t('assistant.mobile.scheduleEnd'), value: end, onChange: setEnd },
    { id: 'timezone', label: t('assistant.mobile.scheduleTimezone'), value: timezone, onChange: setTimezone },
  ];
  const [scheduleError, setScheduleError] = useState<UserMessage | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const insets = useSafeAreaInsets();
  const tabHeight = useBottomTabBarHeight();
  const scroll = useRef<ScrollView>(null);
  const followBottom = useRef(true);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const openRecents = async () => { const ids = await recentConversations(owner); setRecents(ids); setShowRecents(true); };
  const send = () => {
    if (!c.canSend) return;
    try {
      const schedule = assistantSchedule(date, start, end, timezone, Boolean(c.conversation?.task_state.starts_at));
      setScheduleError(null); followBottom.current = true;
      void c.send(c.draft, schedule ?? null);
    } catch (error) { setScheduleError(scheduleErrorMessage(error)); }
  };
  const locked = ['loading', 'sending', 'processing'].includes(c.phase);
  const latest = [...c.messages].reverse().find(message => message.role === 'assistant');
  const replay = c.messages.some(message => message.role === 'assistant' && message.turn_id === c.turn?.turn_id);
  return <SafeAreaView edges={['top']} style={styles.safe}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.safe}>
      <View style={styles.header}><Action onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')}>{t('assistant.mobile.back')}</Action><Text accessibilityRole="header" style={styles.title}>{t('assistant.page.title')}</Text><Text style={styles.muted}>{t('assistant.mobile.subtitle')}</Text>
        <View style={styles.row}><Action onPress={() => { c.startNew(); router.setParams({ conversationId: undefined }); }} disabled={locked}>{t('assistant.mobile.newConversation')}</Action><Action onPress={() => { void openRecents(); }}>{t('assistant.mobile.recentButton')}</Action></View>
      </View>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} onScroll={event => { const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent; followBottom.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 100; }} scrollEventThrottle={100} onContentSizeChange={() => { if (followBottom.current) scroll.current?.scrollToEnd({ animated: false }); }}>
        {showRecents && <View style={styles.card}><Text style={styles.heading}>{t('assistant.recents.title')}</Text><Text style={styles.muted}>{t('assistant.recents.notice')}</Text>{!recents.length && <Text style={styles.text}>{t('assistant.mobile.noRecents')}</Text>}{recents.map(id => <Action key={id} onPress={() => { setShowRecents(false); router.setParams({ conversationId: id }); }}>{t('assistant.recents.conversation', { id: id.slice(0, 8) })}</Action>)}<Action onPress={() => setShowRecents(false)}>{t('assistant.mobile.closeRecents')}</Action></View>}
        {!c.messages.length && ['empty', 'idle'].includes(c.phase) && <View style={styles.card}><Text style={styles.heading}>{t('assistant.conversation.emptyTitle')}</Text><Text style={styles.text}>{t('assistant.mobile.emptyBody')}</Text></View>}
        {c.messages.map(message => <View key={message.id} style={[styles.bubble, message.role === 'user' && styles.userBubble]}><Text style={styles.heading}>{message.role === 'user' ? t('assistant.conversation.you') : t('assistant.conversation.assistantName')}</Text>{message.role === 'user' ? <><Text selectable style={styles.text}>{message.text}</Text>{message.status !== 'completed' && <Text style={styles.muted}>{message.status === 'processing' ? t('assistant.mobile.processing') : t('assistant.conversation.turnIncomplete')}</Text>}</> : message.response && <Reply response={message.response} active={message.id === latest?.id} disabled={!c.canSend} answer={c.setDraft} />}</View>)}
        {c.turn?.response && !replay && <View style={styles.bubble}><Reply response={c.turn.response} active disabled={!c.canSend} answer={c.setDraft} /></View>}
        {locked && <View accessibilityLiveRegion="polite" style={styles.row}><ActivityIndicator color={colors.primary} /><Text style={styles.text}>{c.phase === 'loading' ? t('assistant.conversation.loadingSaved') : c.phase === 'processing' ? t('assistant.conversation.processing') : t('assistant.conversation.sending')}</Text></View>}
        {c.notice && <Text accessibilityRole="alert" style={styles.notice}>{userMessageText(c.notice)}</Text>}
        {c.cooldownUntil > Date.now() && <Text accessibilityLiveRegion="polite" style={styles.notice}>{t('assistant.conversation.cooldown', { time: formatTime(c.cooldownUntil, { second: '2-digit' }) })}</Text>}
        {c.nextCursor && <><Text style={styles.muted}>{t('assistant.conversation.moreAvailable')}</Text><Action disabled={locked || c.cooldownUntil > Date.now()} onPress={() => { void c.loadMore(); }}>{t('assistant.conversation.loadMore')}</Action></>}
        <View style={styles.row}>{c.recoveryAvailable && <Action disabled={locked || c.cooldownUntil > Date.now()} onPress={() => { void c.reload(); }}>{t('assistant.conversation.reload')}</Action>}{c.canRetry && <Action onPress={() => { void c.retry(); }}>{t('assistant.conversation.retry')}</Action>}<Action onPress={() => router.push('/(tabs)/search')}>{t('assistant.conversation.browse')}</Action></View>
        {c.conversation?.task_state.problem_description && <Text style={styles.muted}>{t('assistant.conversation.currentRequest', { description: c.conversation.task_state.problem_description })}</Text>}
        <Action onPress={() => setShowSchedule(!showSchedule)}>{t('assistant.mobile.scheduleToggle')}</Action>
        {showSchedule && <View style={styles.card}>{scheduleFields.map(field => <View key={field.id}><Text style={styles.muted}>{field.label}</Text><TextInput accessibilityLabel={field.label} value={field.value} onChangeText={field.onChange} editable={c.canSend} autoCapitalize="none" style={styles.input} /></View>)}<Text style={styles.muted}>{t('assistant.mobile.scheduleHint')}</Text></View>}
        {scheduleError && <Text accessibilityRole="alert" style={styles.notice}>{userMessageText(scheduleError)}</Text>}
      </ScrollView>
      <View style={[styles.composer, { paddingBottom: keyboardVisible ? spacing.sm : tabHeight + Math.max(insets.bottom, spacing.sm) }]}>
        <Text style={styles.muted}>{t('assistant.mobile.inputCounter', { label: t('assistant.conversation.input'), count: t('assistant.conversation.characterCount', { length: c.draft.length }) })}</Text>
        <TextInput accessibilityLabel={t('assistant.conversation.input')} multiline maxLength={2000} value={c.draft} onChangeText={c.setDraft} editable={!locked && c.phase !== 'uncertain'} placeholder={t('assistant.mobile.placeholder')} style={[styles.input, styles.messageInput]} />
        <Action onPress={send} disabled={!c.canSend || !c.draft.trim()}>{t('assistant.conversation.send')}</Action>
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
export default function AiAssistantScreen() {
  const { user } = useAuth();
  if (!user?.roles.includes('customer') || user.roles.includes('provider')) return <Redirect href="/" />;
  return <Chat key={user.id} owner={user.id} />;
}
