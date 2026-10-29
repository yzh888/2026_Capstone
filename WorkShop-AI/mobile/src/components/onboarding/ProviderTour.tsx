import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { DeviceEventEmitter, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { router, useRootNavigationState, useSegments, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/src/context/AuthContext';
import { colors } from '@/src/theme';
import { ProviderTourFrame } from './ProviderTourFrame';
import { onboardingKey } from './useDismissed';

const routes = ['/(provider)/profile', '/(provider)/services', '/(provider)/availability', '/(provider)'] as const;
const steps = [
  { title: 'Make yourself at home', location: 'Account / Profile', copy: 'This is your business profile. Add your details, photos and certificates whenever you are ready. There is nothing to fill in during this tour.' },
  { title: 'Show what you offer', location: 'Services', copy: 'Create your services here, with a description and price so customers know how you can help. For now, just take a look around.' },
  { title: 'Set your usual hours', location: 'Working hours', copy: 'Choose your regular working days and times here. You can set or change them later — no need to save anything now.' },
  { title: 'Your workspace at a glance', location: 'Dashboard / Overview', copy: 'You are back at your dashboard. Keep an eye on your business overview, requests and bookings here. You are ready to explore.' },
];
const memory = new Map<string, string>();
async function read(key: string) {
  if (memory.has(key)) return memory.get(key);
  try { return Platform.OS === 'web' ? globalThis.localStorage?.getItem(key) : await SecureStore.getItemAsync(key); } catch { return null; }
}
function save(key: string, value: string) {
  memory.set(key, value);
  void (async () => { try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, value);
    else await SecureStore.setItemAsync(key, value);
  } catch { /* Session memory keeps dismissal usable. */ } })();
}
export function ProviderTour({ children }: PropsWithChildren) {
  const { user } = useAuth();
  if (!user || !user.roles.includes('provider') || user.roles.includes('admin')) return <>{children}</>;
  return <AccountTour key={user.id} userId={user.id}>{children}</AccountTour>;
}
function AccountTour({ userId, children }: PropsWithChildren<{ userId: string }>) {
  const [step, setStep] = useState(-3);
  const segments = useSegments();
  const navigation = useRootNavigationState();
  const requestedRoute = useRef<string | null>(null);
  const insets = useSafeAreaInsets();
  const key = `onboarding.provider-tour.v1.${userId}`;
  const screens = (segments as readonly string[]).filter((segment) => segment !== 'index');
  const last = screens[screens.length - 1] as string;
  const dashboard = last === '(provider)' || last === 'index';
  const expected = ['profile', 'services', 'availability'][step];
  const ready = step >= 0 && (step === 3 ? dashboard : last === expected);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const stored = await read(key);
      const dismissed = !stored && await read(onboardingKey(userId, 'provider')) === 'true';
      if (alive) setStep(stored === 'done' || dismissed ? -1 : stored && /^[0-3]$/.test(stored) ? Number(stored) : -2);
    })();
    return () => { alive = false; };
  }, [key, userId]);
  useEffect(() => {
    if (step === -2 && dashboard) { save(key, '0'); setStep(0); }
    if (ready) { requestedRoute.current = null; return; }
    if (step < 0 || !navigation?.key) return;
    const target = routes[step];
    if (requestedRoute.current === target) return;
    requestedRoute.current = target;
    // This tour switches sibling tabs; REPLACE is a stack-only action here.
    // Keep navigation in one effect so a button and its state update cannot both dispatch.
    router.navigate(target as Href);
  }, [dashboard, step, ready, key, navigation?.key]);
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('provider-tour:start', () => { save(key, '0'); setStep(0); });
    return () => sub.remove();
  }, [key]);
  const close = useCallback(() => { requestedRoute.current = null; save(key, 'done'); save(onboardingKey(userId, 'provider'), 'true'); setStep(-1); }, [key, userId]);
  const go = useCallback((next: number) => { save(key, String(next)); setStep(next); }, [key]);
  if (Platform.OS !== 'web') return <ProviderTourFrame active={step >= 0} ready={ready} step={step} close={close} go={go}>{children}</ProviderTourFrame>;
  if (!ready) return <>{children}</>;
  const item = steps[step];
  return <>{children}<Modal transparent visible animationType="fade" onRequestClose={close}>
    <View style={[styles.scrim, { paddingBottom: Math.max(insets.bottom, 16), paddingTop: Math.max(insets.top, 16) }]}>
      <View accessibilityViewIsModal style={styles.panel}>
        <ScrollView bounces={false} contentContainerStyle={styles.content}>
          <View style={styles.top}><Text style={styles.eyebrow}>YOUR PROVIDER WORKSPACE</Text><Pressable accessibilityRole="button" accessibilityLabel="Close provider tour" onPress={close} style={styles.close}><Text style={styles.closeText}>×</Text></Pressable></View>
          <View style={styles.number}><Text style={styles.numberText}>0{step + 1}</Text></View>
          <Text style={styles.location}>{item.location}</Text>
          <Text accessibilityRole="header" style={styles.title}>{item.title}</Text>
          <Text style={styles.copy}>{item.copy}</Text>
          <View style={styles.position}><View style={styles.dots}>{steps.map((_, index) => <View key={index} style={[styles.dot, step === index && styles.current]} />)}</View><Text accessibilityLabel={`Step ${step + 1} of 4`} style={styles.location}>{step + 1} / 4</Text></View>
          <View style={styles.footer}><Pressable accessibilityRole="button" onPress={close} style={styles.button}><Text style={styles.location}>Skip tour</Text></Pressable><View style={styles.buttons}>
            {step > 0 && <Pressable accessibilityRole="button" onPress={() => go(step - 1)} style={styles.button}><Text style={styles.back}>Back</Text></Pressable>}
            <Pressable accessibilityRole="button" onPress={() => step === 3 ? close() : go(step + 1)} style={[styles.button, styles.next]}><Text style={styles.nextText}>{step === 3 ? 'Finish' : 'Next'} →</Text></Pressable>
          </View></View>
        </ScrollView>
      </View>
    </View>
  </Modal></>;
}
const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(24,42,37,0.24)', justifyContent: 'flex-end', paddingHorizontal: 12 },
  panel: { backgroundColor: '#fffefa', borderRadius: 24, borderWidth: 1, borderColor: '#dce5df', maxHeight: '90%', overflow: 'hidden' },
  content: { padding: 24 }, top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  eyebrow: { color: colors.primary, fontSize: 10, letterSpacing: 1.5, fontWeight: '700', flexShrink: 1 },
  close: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' }, closeText: { fontSize: 27, color: '#53665e' },
  number: { width: 52, height: 52, borderRadius: 16, backgroundColor: '#e3eee7', alignItems: 'center', justifyContent: 'center', marginTop: 12, marginBottom: 22 },
  numberText: { fontSize: 22, color: colors.primary, fontWeight: '700' }, location: { color: '#64756d', fontSize: 12 },
  title: { fontSize: 27, color: '#26312f', fontWeight: '700', marginTop: 6, marginBottom: 12 }, copy: { fontSize: 15, color: '#58665f', lineHeight: 25 },
  position: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 22 }, dots: { flexDirection: 'row', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#dce5df' }, current: { width: 23, backgroundColor: colors.primary },
  footer: { borderTopWidth: 1, borderTopColor: '#e4e9e4', paddingTop: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  buttons: { flexDirection: 'row', gap: 8 }, button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 11 },
  back: { color: colors.primary, fontWeight: '600' }, next: { backgroundColor: colors.primary, paddingHorizontal: 18 }, nextText: { color: '#fff', fontWeight: '600' },
});
