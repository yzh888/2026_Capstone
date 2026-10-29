import { useTranslation } from 'react-i18next';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AccessibilityInfo, BackHandler, Keyboard, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { BottomTabBarButtonProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HapticTab } from '@/components/haptic-tab';
import { colors } from '@/src/theme';
import { providerTourCopy } from '@/src/content/providerTour';
type Rect = { x: number; y: number; width: number; height: number };
type FrameState = { active: boolean; target: string };
const FrameContext = createContext<FrameState | null>(null);
// React Navigation forwards tabBarAccessibilityLabel as aria-label in this version.
// Highlight the real button; no coordinate measurement is needed without an arrow.
export function ProviderTourTabButton(props: BottomTabBarButtonProps) {
  const frame = useContext(FrameContext);
  const label = props['aria-label'] ?? props.accessibilityLabel ?? '';
  const highlighted = frame?.active && frame.target === label;
  return <HapticTab {...props} style={[props.style, highlighted && styles.highlight]} />;
}
const BarContext = createContext<{ measure: (view: View | null) => void; revision: string; active: boolean } | null>(null);
// Inside the existing tabBarBackground: its bounds are the real bar bounds.
export function ProviderTourBarBoundary() {
  const frame = useContext(BarContext), ref = useRef<View>(null);
  const measure = frame?.measure, revision = frame?.revision;
  useEffect(() => {
    if (!frame?.active) return;
    const id = requestAnimationFrame(() => measure?.(ref.current));
    return () => cancelAnimationFrame(id);
  }, [frame?.active, measure, revision]);
  return <View ref={ref} collapsable={false} pointerEvents="none" onLayout={() => measure?.(ref.current)} style={StyleSheet.absoluteFill} />;
}
export function ProviderTourFrame({ children, active, ready, step, close, go }: PropsWithChildren<{ active: boolean; ready: boolean; step: number; close: () => void; go: (step: number) => void }>) {
  const { i18n } = useTranslation();
  const copy = useMemo(() => providerTourCopy(i18n.language), [i18n.language]);
  const [layoutEpoch, setLayoutEpoch] = useState(0);
  const root = useRef<View>(null), [size, setSize] = useState({ width: 0, height: 0 });
  const [bar, setBar] = useState<{ revision: string; rect: Rect } | null>(null);
  const window = useWindowDimensions(), insets = useSafeAreaInsets(), item = copy.steps[Math.max(0, step)];
  const target = item.target;
  const revision = `${window.width}:${window.height}:${window.fontScale}:${insets.top}:${insets.bottom}:${insets.left}:${insets.right}:${size.width}:${size.height}:${step}:${layoutEpoch}`;
  const current = useRef({ active, target, revision }); current.current = { active, target, revision };
  const measureBar = useCallback((view: View | null) => {
    const revision = current.current.revision;
    root.current?.measureInWindow((rx, ry) => view?.measureInWindow((x, y, width, height) => {
      if (revision === current.current.revision && width > 0 && height > 0) setBar({ revision, rect: { x: x-rx, y: y-ry, width, height } });
    }));
  }, []);
  useEffect(() => {
    if (!active) return;
    Keyboard.dismiss();
    const keyboard = Keyboard.addListener('keyboardDidHide', () => setLayoutEpoch(value => value + 1));
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => { sub.remove(); keyboard.remove(); };
  }, [active, close]);
  const barRect = bar?.revision === revision ? bar.rect : null;
  const visible = active && ready && barRect !== null;
  useEffect(() => {
    if (visible) AccessibilityInfo.announceForAccessibility(`${copy.progress(step)}. ${item.location}. ${item.title}. ${item.description} ${item.hint}`);
  }, [visible, step, item, copy]);
  const height = barRect ? Math.max(0, barRect.y - Math.max(insets.top, 12) - 24) : 0;
  return <FrameContext.Provider value={{ active, target }}><BarContext.Provider value={{ active, revision, measure: measureBar }}>
    <View ref={root} collapsable={false} style={styles.root} onLayout={event => { const {width,height}=event.nativeEvent.layout; setSize(old=>old.width===width && old.height===height ? old : {width,height}); }}>
      <View style={styles.root} pointerEvents={active ? 'none' : 'auto'} accessibilityElementsHidden={active} importantForAccessibility={active ? 'no-hide-descendants' : 'auto'}>{children}</View>
      {active && <View style={styles.overlay} accessibilityViewIsModal importantForAccessibility="yes">
        <View pointerEvents="none" style={[styles.shade, { height: barRect ? barRect.y : size.height }]} />
        {(!visible || height <= 0) && <Pressable accessibilityRole="button" accessibilityLabel={copy.close} onPress={close} style={[styles.close, styles.loadingClose, { top: Math.max(insets.top, 12), right: Math.max(insets.right, 12) }]}><Text style={styles.closeText}>×</Text></Pressable>}
        {visible && height > 0 && <View style={[styles.card, { bottom: size.height-barRect.y+12, maxHeight: height, left: Math.max(insets.left,12), right: Math.max(insets.right,12) }]}>
          <View style={styles.heading}><Text accessibilityLabel={`${copy.progress(step)}. ${item.location}`} style={styles.progress}>{copy.progress(step)} · {item.location}</Text><Pressable accessibilityRole="button" accessibilityLabel={copy.close} onPress={close} style={styles.close}><Text style={styles.closeText}>×</Text></Pressable></View>
          <ScrollView bounces={false} style={styles.body} contentContainerStyle={styles.bodyContent}><Text accessibilityRole="header" style={styles.title}>{item.title}</Text><Text style={styles.description}>{item.description}</Text>{item.hint ? <Text style={styles.hint}>{item.hint}</Text> : null}</ScrollView>
          <View style={styles.footer}><Pressable accessibilityRole="button" accessibilityLabel={copy.skip} onPress={close} style={styles.button}><Text style={styles.secondary}>{copy.skip}</Text></Pressable><View style={styles.actions}>
            {step>0 && <Pressable accessibilityRole="button" accessibilityLabel={copy.back} onPress={()=>go(step-1)} style={styles.button}><Text style={styles.secondary}>{copy.back}</Text></Pressable>}
            <Pressable accessibilityRole="button" accessibilityLabel={step===3 ? copy.finish : copy.next} onPress={()=>step===3 ? close() : go(step+1)} style={[styles.button,styles.next]}><Text style={styles.nextText}>{step===3 ? copy.finish : copy.next}</Text></Pressable>
          </View></View>
        </View>}
      </View>}
    </View>
  </BarContext.Provider></FrameContext.Provider>;
}
const styles=StyleSheet.create({
 root:{flex:1},highlight:{backgroundColor:colors.primarySoft,borderColor:colors.primary,borderWidth:2,borderRadius:12},
 overlay:{...StyleSheet.absoluteFillObject,zIndex:30,elevation:30},shade:{position:'absolute',top:0,left:0,right:0,backgroundColor:'rgba(24,42,37,0.25)'},
 card:{position:'absolute',borderRadius:18,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,overflow:'hidden'},
 loadingClose:{position:'absolute',backgroundColor:colors.surface,borderRadius:12},
 heading:{flexShrink:0,paddingLeft:16,paddingRight:4,flexDirection:'row',alignItems:'center',gap:4},progress:{flex:1,color:colors.primary,fontSize:12,fontWeight:'600'},
 close:{minHeight:44,minWidth:44,alignItems:'center',justifyContent:'center'},closeText:{fontSize:26,color:colors.primary},
 body:{flexShrink:1},bodyContent:{paddingHorizontal:16,paddingBottom:12},title:{fontSize:21,fontWeight:'700',color:colors.text,marginBottom:6},description:{fontSize:14,color:colors.muted,lineHeight:21},hint:{fontSize:12,color:colors.primary,marginTop:6},
 footer:{flexShrink:0,borderTopWidth:1,borderColor:colors.border,padding:8,flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:4},actions:{maxWidth:'100%',flexShrink:1,flexDirection:'row',flexWrap:'wrap',gap:4},button:{maxWidth:'100%',minHeight:44,paddingHorizontal:12,justifyContent:'center',borderRadius:10},secondary:{color:colors.primary,fontWeight:'600',fontSize:14},next:{backgroundColor:colors.primary},nextText:{color:colors.white,fontWeight:'600',fontSize:14},
});
