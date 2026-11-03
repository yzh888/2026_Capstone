import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { demandForecastApi, type DemandCatalogue, type DemandForecast } from '@/src/api/demandForecast';
import { PrimaryButton } from '@/src/components/Buttons';
import { categoryLabel } from '@/src/components/provider/providerLabels';
import { ProviderScreen } from '@/src/components/provider/ProviderScreen';
import { formatLocale } from '@/src/i18n';
import { providerScreenStyles as shared } from '@/src/styles/provider/screens';
import { colors, radius, spacing } from '@/src/theme';
import { messageForError } from '@/src/utils/errors';
import { formatNumber } from '@/src/utils/format';

const DAYS = [7, 14, 30] as const;
const PROXY_NOTICE = 'Demo estimate only. This municipal proxy is not commercial marketplace demand and must be recalibrated with WorkShop requests and bookings.';

function forecastDate(value: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return new Intl.DateTimeFormat(formatLocale(), options).format(date);
}

function ChoiceField({ disabled, label, onSelect, options, value, visible, onClose, onOpen, optionLabel = (option) => option }: {
  disabled: boolean;
  label: string;
  onSelect(value: string): void;
  options: string[];
  value: string;
  visible: boolean;
  onClose(): void;
  onOpen(): void;
  optionLabel?(option: string): string;
}) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <Pressable accessibilityLabel={`${label}: ${optionLabel(value)}`} accessibilityRole="button" accessibilityState={{ disabled, expanded: visible }} disabled={disabled} onPress={onOpen} style={[styles.select, disabled && styles.dim]}>
      <Text style={styles.selectText}>{optionLabel(value)}</Text><Text style={styles.chevron}>⌄</Text>
    </Pressable>
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <Pressable accessibilityRole="button" onPress={onClose} style={styles.modalBackdrop}>
        <View accessibilityViewIsModal style={styles.modalCard}>
          <Text style={styles.modalTitle}>{label}</Text>
          <ScrollView contentContainerStyle={styles.optionList} showsVerticalScrollIndicator={false}>
            {options.map((option) => {
              const selected = option === value;
              return <Pressable accessibilityLabel={`${label}: ${optionLabel(option)}`} accessibilityRole="radio" accessibilityState={{ checked: selected }} key={option} onPress={() => { onSelect(option); onClose(); }} style={[styles.option, selected && styles.optionSelected]}>
                <Text style={[styles.optionText, selected && styles.optionTextSelected]}>{optionLabel(option)}</Text>
              </Pressable>;
            })}
          </ScrollView>
        </View>
      </Pressable>
    </Modal>
  </View>;
}

export default function ProviderDemandForecastScreen() {
  const { t } = useTranslation();
  const [catalogueAttempt, setCatalogueAttempt] = useState(0);
  const [catalogue, setCatalogue] = useState<DemandCatalogue | null>(null);
  const [catalogueLoading, setCatalogueLoading] = useState(true);
  const [catalogueError, setCatalogueError] = useState<unknown>(null);
  const [category, setCategory] = useState('plumbing');
  const [region, setRegion] = useState('');
  const [days, setDays] = useState<(typeof DAYS)[number]>(7);
  const [picker, setPicker] = useState<'category' | 'region' | null>(null);
  const [result, setResult] = useState<DemandForecast | null>(null);
  const [forecastError, setForecastError] = useState<unknown>(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const catalogueRequest = useRef(0), forecastRequest = useRef(0), forecastFlight = useRef(false), forecastController = useRef<AbortController | null>(null);

  useEffect(() => {
    const sequence = catalogueRequest, request = ++sequence.current, controller = new AbortController();
    setCatalogueLoading(true); setCatalogueError(null);
    void demandForecastApi.catalogue(controller.signal).then((value) => {
      if (request !== catalogueRequest.current) return;
      setCatalogue(value);
      setCategory(value.supportedCategories[0] ?? '');
      setRegion(value.regions.includes('Şahinbey') ? 'Şahinbey' : value.regions[0] ?? '');
    }).catch((error) => {
      if (request === catalogueRequest.current && !controller.signal.aborted) setCatalogueError(error);
    }).finally(() => {
      if (request === catalogueRequest.current) setCatalogueLoading(false);
    });
    return () => { sequence.current++; controller.abort(); };
  }, [catalogueAttempt]);

  useEffect(() => () => { forecastRequest.current++; forecastController.current?.abort(); }, []);

  const clearResult = () => {
    forecastRequest.current++; forecastController.current?.abort(); forecastController.current = null; forecastFlight.current = false;
    setForecastLoading(false); setForecastError(null); setResult(null);
  };
  const selectCategory = (value: string) => { clearResult(); setCategory(value); };
  const selectRegion = (value: string) => { clearResult(); setRegion(value); };
  const selectDays = (value: (typeof DAYS)[number]) => { clearResult(); setDays(value); };
  const runForecast = async () => {
    if (forecastFlight.current || !category || !region) return;
    const request = ++forecastRequest.current, controller = new AbortController();
    forecastFlight.current = true; forecastController.current = controller;
    setForecastLoading(true); setForecastError(null); setResult(null);
    try {
      const value = await demandForecastApi.forecast(category, region, days, controller.signal);
      if (request === forecastRequest.current) setResult(value);
    } catch (error) {
      if (request === forecastRequest.current && !controller.signal.aborted) setForecastError(error);
    } finally {
      if (request === forecastRequest.current) {
        forecastFlight.current = false; forecastController.current = null; setForecastLoading(false);
      }
    }
  };
  const maximum = useMemo(() => Math.max(1, ...(result?.forecast.map((point) => point.high) ?? [])), [result]);
  const controlsDisabled = !catalogue || catalogueLoading || forecastLoading;

  return <ProviderScreen>
    <View><Text style={shared.eyebrow}>{t('providerWorkspace.demandForecast.kicker')}</Text><Text style={shared.title}>{t('providerWorkspace.demandForecast.title')}</Text><Text style={shared.subtitle}>{t('providerWorkspace.demandForecast.intro')}</Text></View>
    {catalogueLoading ? <View style={styles.stateCard}><ActivityIndicator color={colors.primary} /><Text style={styles.stateCopy}>{t('providerWorkspace.demandForecast.catalogueLoading')}</Text></View> : null}
    {!catalogueLoading && catalogueError ? <View style={styles.stateCard}><Text style={styles.error}>{messageForError(catalogueError)}</Text><PrimaryButton label={t('providerWorkspace.demandForecast.retry')} onPress={() => setCatalogueAttempt((value) => value + 1)} /></View> : null}
    {catalogue ? <View style={[shared.card, styles.formCard]}>
      <ChoiceField disabled={controlsDisabled} label={t('providerWorkspace.demandForecast.category')} onClose={() => setPicker(null)} onOpen={() => setPicker('category')} onSelect={selectCategory} optionLabel={(value) => categoryLabel(value, value)} options={catalogue.supportedCategories} value={category} visible={picker === 'category'} />
      <ChoiceField disabled={controlsDisabled} label={t('providerWorkspace.demandForecast.region')} onClose={() => setPicker(null)} onOpen={() => setPicker('region')} onSelect={selectRegion} options={catalogue.regions} value={region} visible={picker === 'region'} />
      <View style={styles.field}><Text style={styles.label}>{t('providerWorkspace.demandForecast.days')}</Text><View style={styles.dayRow}>{DAYS.map((value) => <Pressable accessibilityRole="radio" accessibilityState={{ checked: days === value, disabled: controlsDisabled }} disabled={controlsDisabled} key={value} onPress={() => selectDays(value)} style={[styles.dayChip, days === value && styles.dayChipSelected, controlsDisabled && styles.dim]}><Text style={[styles.dayText, days === value && styles.dayTextSelected]}>{value}</Text></Pressable>)}</View></View>
      <PrimaryButton disabled={!category || !region || catalogueLoading} label={forecastLoading ? t('providerWorkspace.demandForecast.loading') : t('providerWorkspace.demandForecast.run')} loading={forecastLoading} onPress={() => void runForecast()} />
    </View> : null}
    {forecastError ? <View style={styles.stateCard}><Text style={styles.error}>{messageForError(forecastError)}</Text><PrimaryButton label={t('providerWorkspace.demandForecast.retry')} onPress={() => void runForecast()} /></View> : null}
    {result ? <View style={[shared.card, styles.results]}>
      <View style={styles.notice}><Text style={styles.noticeText}><Text style={styles.noticeTitle}>{t('providerWorkspace.demandForecast.proxyTitle')} </Text>{result.model.notice === PROXY_NOTICE ? t('providerWorkspace.demandForecast.proxyNotice') : result.model.notice}</Text></View>
      <Text style={styles.resultTitle}>{t('providerWorkspace.demandForecast.resultTitle')}</Text>
      {result.forecast.length ? <View style={styles.bars}>{result.forecast.map((point) => <View key={point.date} style={styles.barRow}>
        <View style={styles.barHeading}><Text style={styles.date}>{forecastDate(point.date)}</Text><Text style={styles.predicted}>{formatNumber(point.predicted)}</Text></View>
        <View style={styles.barTrack}><View testID={`forecast-bar-${point.date}`} style={[styles.barFill, { width: `${Math.max(2, point.predicted / maximum * 100)}%` }]} /></View>
        <Text style={styles.range}>{t('providerWorkspace.demandForecast.range', { low: formatNumber(point.low), high: formatNumber(point.high) })}</Text>
      </View>)}</View> : <View style={styles.empty}><Text style={styles.emptyTitle}>{t('providerWorkspace.demandForecast.emptyTitle')}</Text><Text style={styles.stateCopy}>{t('providerWorkspace.demandForecast.emptyCopy')}</Text></View>}
      <View style={styles.model}><Text style={styles.modelText}>{t('providerWorkspace.demandForecast.model', { name: result.model.name, date: forecastDate(result.model.trainingEnd, { day: 'numeric', month: 'short', year: 'numeric' }) })}</Text><Text style={styles.modelText}>{t('providerWorkspace.demandForecast.source', { source: result.model.source })}</Text></View>
    </View> : null}
  </ProviderScreen>;
}

const styles = StyleSheet.create({
  formCard: { gap: spacing.md }, field: { gap: spacing.xs }, label: { color: colors.text, fontSize: 13, fontWeight: '800' },
  select: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.background, paddingHorizontal: spacing.md }, selectText: { color: colors.text, flex: 1, fontWeight: '700' }, chevron: { color: colors.primary, fontSize: 22, fontWeight: '800' },
  modalBackdrop: { flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: 'rgba(38,49,47,0.45)' }, modalCard: { maxHeight: '70%', borderRadius: radius.lg, backgroundColor: colors.surface, padding: spacing.md, gap: spacing.sm }, modalTitle: { color: colors.text, fontSize: 20, fontWeight: '800' }, optionList: { gap: spacing.xs }, option: { minHeight: 48, justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.md }, optionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft }, optionText: { color: colors.text }, optionTextSelected: { color: colors.primary, fontWeight: '800' },
  dayRow: { flexDirection: 'row', gap: spacing.sm }, dayChip: { minWidth: 58, alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }, dayChipSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft }, dayText: { color: colors.text, fontWeight: '700' }, dayTextSelected: { color: colors.primary, fontWeight: '800' },
  stateCard: { gap: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, padding: spacing.lg }, stateCopy: { color: colors.muted, lineHeight: 20, textAlign: 'center' }, error: { color: colors.error, lineHeight: 20, textAlign: 'center' }, dim: { opacity: 0.55 },
  results: { gap: spacing.md }, notice: { borderRadius: radius.sm, backgroundColor: colors.warningSoft, padding: spacing.md }, noticeText: { color: colors.warning, lineHeight: 20 }, noticeTitle: { fontWeight: '900' }, resultTitle: { color: colors.text, fontSize: 19, fontWeight: '800' }, bars: { gap: spacing.md }, barRow: { gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm }, barHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, date: { color: colors.text, fontWeight: '700' }, predicted: { color: colors.primary, fontSize: 18, fontWeight: '900' }, barTrack: { height: 12, overflow: 'hidden', borderRadius: radius.pill, backgroundColor: colors.primarySoft }, barFill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.primary }, range: { color: colors.muted, fontSize: 12 },
  empty: { gap: spacing.xs, alignItems: 'center', paddingVertical: spacing.lg }, emptyTitle: { color: colors.text, fontSize: 17, fontWeight: '800' }, model: { gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm }, modelText: { color: colors.muted, fontSize: 12, lineHeight: 18 },
});
