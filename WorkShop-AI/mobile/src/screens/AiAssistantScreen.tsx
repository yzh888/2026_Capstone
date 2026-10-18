import { router, useLocalSearchParams, Redirect } from 'expo-router';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useAiConversation } from '../hooks/useAiConversation';
import { recentConversations } from '../storage/aiRecent';
import { colors, spacing } from '../theme';
import { Action, AiReply as Reply } from '../components/assistant/AiReply';
import { styles } from '../components/assistant/styles';
import { assistantSchedule } from '../utils/assistantSchedule';

function Chat({ owner }: { owner: string }) {
  const params = useLocalSearchParams<{ conversationId?: string | string[] }>();
  const conversationId = Array.isArray(params.conversationId) ? params.conversationId[0] : params.conversationId;
  const c = useAiConversation(conversationId, id => router.setParams({ conversationId: id }));
  const [recents, setRecents] = useState<string[]>([]);
  const [showRecents, setShowRecents] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [date, setDate] = useState(''), [start, setStart] = useState(''), [end, setEnd] = useState(''), [timezone, setTimezone] = useState('');
  const scheduleFields = [
    { label: 'Requested date (YYYY-MM-DD)', value: date, onChange: setDate },
    { label: 'Start time (HH:mm)', value: start, onChange: setStart },
    { label: 'End time (HH:mm)', value: end, onChange: setEnd },
    { label: 'Service timezone (for example Europe/Istanbul)', value: timezone, onChange: setTimezone },
  ];
  const [scheduleError, setScheduleError] = useState('');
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
      setScheduleError(''); followBottom.current = true;
      void c.send(c.draft, schedule ?? null);
    } catch (error) { setScheduleError(error instanceof Error ? error.message : 'Check the requested date and time.'); }
  };
  const locked = ['loading', 'sending', 'processing'].includes(c.phase);
  const latest = [...c.messages].reverse().find(message => message.role === 'assistant');
  const replay = c.messages.some(message => message.role === 'assistant' && message.turn_id === c.turn?.turn_id);
  return <SafeAreaView edges={['top']} style={styles.safe}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.safe}>
      <View style={styles.header}><Action onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')}>Back</Action><Text accessibilityRole="header" style={styles.title}>AI Assistant</Text><Text style={styles.muted}>Find local services with guided questions</Text>
        <View style={styles.row}><Action onPress={() => { c.startNew(); router.setParams({ conversationId: undefined }); }} disabled={locked}>New conversation</Action><Action onPress={() => { void openRecents(); }}>Recent on this device</Action></View>
      </View>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} onScroll={event => { const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent; followBottom.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 100; }} scrollEventThrottle={100} onContentSizeChange={() => { if (followBottom.current) scroll.current?.scrollToEnd({ animated: false }); }}>
        {showRecents && <View style={styles.card}><Text style={styles.heading}>Recent conversations on this device</Text><Text style={styles.muted}>Only IDs are saved. This is not complete cross-device history.</Text>{!recents.length && <Text style={styles.text}>No recent conversations on this device.</Text>}{recents.map(id => <Action key={id} onPress={() => { setShowRecents(false); router.setParams({ conversationId: id }); }}>{`Conversation ${id.slice(0, 8)}`}</Action>)}<Action onPress={() => setShowRecents(false)}>Close recent conversations</Action></View>}
        {!c.messages.length && ['empty', 'idle'].includes(c.phase) && <View style={styles.card}><Text style={styles.heading}>What can we help you with?</Text><Text style={styles.text}>Describe the service and city or district you need. No conversation is created until you send.</Text></View>}
        {c.messages.map(message => <View key={message.id} style={[styles.bubble, message.role === 'user' && styles.userBubble]}><Text style={styles.heading}>{message.role === 'user' ? 'You' : 'AI Assistant'}</Text>{message.role === 'user' ? <><Text selectable style={styles.text}>{message.text}</Text>{message.status !== 'completed' && <Text style={styles.muted}>{message.status === 'processing' ? 'Processing…' : 'This saved turn did not complete.'}</Text>}</> : message.response && <Reply response={message.response} active={message.id === latest?.id} disabled={!c.canSend} answer={c.setDraft} />}</View>)}
        {c.turn?.response && !replay && <View style={styles.bubble}><Reply response={c.turn.response} active disabled={!c.canSend} answer={c.setDraft} /></View>}
        {locked && <View accessibilityLiveRegion="polite" style={styles.row}><ActivityIndicator color={colors.primary} /><Text style={styles.text}>{c.phase === 'loading' ? 'Loading saved conversation…' : c.phase === 'processing' ? 'Your AI turn is processing…' : 'Sending your request…'}</Text></View>}
        {c.notice !== '' && <Text accessibilityRole="alert" style={styles.notice}>{c.notice}</Text>}
        {c.cooldownUntil > Date.now() && <Text accessibilityLiveRegion="polite" style={styles.notice}>Please wait until {new Date(c.cooldownUntil).toLocaleTimeString()} before retrying.</Text>}
        {c.nextCursor && <><Text style={styles.muted}>More messages are available. Load them before continuing.</Text><Action disabled={locked || c.cooldownUntil > Date.now()} onPress={() => { void c.loadMore(); }}>Load next messages</Action></>}
        <View style={styles.row}>{c.recoveryAvailable && <Action disabled={locked || c.cooldownUntil > Date.now()} onPress={() => { void c.reload(); }}>Reload saved conversation</Action>}{c.canRetry && <Action onPress={() => { void c.retry(); }}>Retry same request</Action>}<Action onPress={() => router.push('/(tabs)/search')}>Browse services manually</Action></View>
        {c.conversation?.task_state.problem_description && <Text style={styles.muted}>Current request: {c.conversation.task_state.problem_description}</Text>}
        <Action onPress={() => setShowSchedule(!showSchedule)}>Optional service date and time</Action>
        {showSchedule && <View style={styles.card}>{scheduleFields.map(field => <View key={field.label}><Text style={styles.muted}>{field.label}</Text><TextInput accessibilityLabel={field.label} value={field.value} onChangeText={field.onChange} editable={c.canSend} autoCapitalize="none" style={styles.input} /></View>)}<Text style={styles.muted}>Use an explicit service timezone. Editing these fields does not send a message.</Text></View>}
        {scheduleError !== '' && <Text accessibilityRole="alert" style={styles.notice}>{scheduleError}</Text>}
      </ScrollView>
      <View style={[styles.composer, { paddingBottom: keyboardVisible ? spacing.sm : tabHeight + Math.max(insets.bottom, spacing.sm) }]}>
        <Text style={styles.muted}>Your service request or reply · {c.draft.length}/2,000</Text>
        <TextInput accessibilityLabel="Your service request or reply" multiline maxLength={2000} value={c.draft} onChangeText={c.setDraft} editable={!locked && c.phase !== 'uncertain'} placeholder="Describe your service need…" style={[styles.input, styles.messageInput]} />
        <Action onPress={send} disabled={!c.canSend || !c.draft.trim()}>Send to AI</Action>
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
export default function AiAssistantScreen() {
  const { user } = useAuth();
  if (!user?.roles.includes('customer') || user.roles.includes('provider')) return <Redirect href="/" />;
  return <Chat key={user.id} owner={user.id} />;
}
