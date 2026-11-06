import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { providerApi, type ProviderWorkspace, type ServiceDescriptionDraft, type ServiceDraft, type ServicePricingInput } from '@/src/api/provider';
import { categoryLabel, failureMessage } from '@/src/components/provider/providerLabels';
import type { Service } from '@/src/types/marketplace';
import { colors, radius, spacing } from '@/src/theme';
import { userMessageText, type UserMessage } from '@/src/utils/errors';
import { formatMoney } from '@/src/utils/format';
import { currencyFractionDigits, majorToMinorUnits } from '@/src/components/provider/quoteValidation';
import { SUPPORTED_CURRENCIES, regionCurrency } from '@/src/utils/currencies';
const note = (e: unknown) => failureMessage(e, 'providerWorkspace.serviceEditor.saveFailed');
const blank = (): ServiceDraft => ({ categoryId: '', title: '', description: '', priceMinor: 0, currency: regionCurrency(), skills: [], status: 'active' });
const defaultPricing = (): ServicePricingInput => ({ priceKind: 'fixed', unit: 'job', inclusions: { labor: true, materials: false, tax: true, travel: true } });
const PRICE_BASIS_OPTIONS = [
  { value: 'fixed-job', priceKind: 'fixed', unit: 'job' },
  { value: 'rate-hour', priceKind: 'rate', unit: 'hour' },
  { value: 'rate-item', priceKind: 'rate', unit: 'item' },
  { value: 'rate-square-metre', priceKind: 'rate', unit: 'square_metre' },
  { value: 'starting-job', priceKind: 'starting', unit: 'job' },
] as const satisfies readonly { value: string; priceKind: ServicePricingInput['priceKind']; unit: ServicePricingInput['unit'] }[];
const INCLUSIONS = ['labor', 'materials', 'tax', 'travel'] as const;
const SERVICE_STATUSES = ['active', 'draft', 'inactive'] as const;
const parseSkills = (value: string) => value.split(',').map((item) => item.trim()).filter(Boolean);
// The price is typed in major units (lira, dollars, yen) and stored in the currency's minor units.
const priceText = (priceMinor: number, currency: string) => { const digits = currencyFractionDigits(currency); return (priceMinor / 10 ** digits).toFixed(digits); };
export default function ProviderServicesScreen() {
  const tabBarHeight = useBottomTabBarHeight();
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<ProviderWorkspace | null>(null), [draft, setDraft] = useState<ServiceDraft>(blank()), [editing, setEditing] = useState<Service | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<UserMessage | null>(null), [price, setPrice] = useState('');
  const [pricing, setPricing] = useState<ServicePricingInput>(defaultPricing), [pricingOpen, setPricingOpen] = useState(false), [pricingLoading, setPricingLoading] = useState(false), [pricingReady, setPricingReady] = useState(true), [pricingError, setPricingError] = useState(false);
  const [generating, setGenerating] = useState(false), [descriptionDraft, setDescriptionDraft] = useState<ServiceDescriptionDraft | null>(null);
  const [skills, setSkills] = useState(''), [titleInvalid, setTitleInvalid] = useState(false);
  const flight = useRef(false), pricingRequest = useRef(0), generationFlight = useRef(false), generationRequest = useRef(0), generationController = useRef<AbortController | null>(null);
  const priceDigits = currencyFractionDigits(draft.currency);
  const resetGeneration = () => { generationRequest.current++; generationController.current?.abort(); generationController.current = null; generationFlight.current = false; setGenerating(false); setDescriptionDraft(null); };
  useEffect(() => { let live = true; const pricingSequence = pricingRequest, generationSequence = generationRequest, activeGeneration = generationController; providerApi.workspace().then((next) => { if (live) { setData(next); setDraft((d) => ({ ...d, categoryId: next.categories[0]?.id || '' })); } }).catch((e) => live && setError(note(e))); return () => { live = false; pricingSequence.current++; generationSequence.current++; activeGeneration.current?.abort(); }; }, []);
  const loadPricing = async (serviceId: string) => { const request = ++pricingRequest.current; setPricing(defaultPricing()); setPricingLoading(true); setPricingReady(false); setPricingError(false); setError(null); try { const { pricing: declaration } = await providerApi.getServicePricing(serviceId); if (request !== pricingRequest.current) return; if (declaration.details) { const inclusions = declaration.details.scope.inclusions; setPricing({ priceKind: declaration.details.basis.price_kind, unit: declaration.details.basis.unit, inclusions: { labor: inclusions.labor === 'included', materials: inclusions.materials === 'included', tax: inclusions.tax === 'included', travel: inclusions.travel === 'included' } }); } setPricingReady(true); } catch (e) { if (request !== pricingRequest.current) return; setPricingError(true); setPricingOpen(true); setError(failureMessage(e, 'providerWorkspace.serviceEditor.priceDetailsLoadFailed')); } finally { if (request === pricingRequest.current) setPricingLoading(false); } };
  const generateDescription = async () => { if (generationFlight.current || busy) return; const category = data?.categories.find((item) => item.id === draft.categoryId); if (draft.title.trim().length < 2) { setTitleInvalid(true); return; } if (!category) { setError({ key: 'providerWorkspace.serviceForm.generateMissingInput' }); return; } const request = ++generationRequest.current, controller = new AbortController(); generationFlight.current = true; generationController.current = controller; setGenerating(true); setError(null); try { const { draft: generated } = await providerApi.generateServiceDescription({ categoryName: category.name, title: draft.title.trim(), skills: parseSkills(skills), serviceDetails: draft.description.trim() || undefined, tone: 'professional', language: i18n.resolvedLanguage?.startsWith('tr') ? 'tr' : 'en' }, controller.signal); if (request === generationRequest.current) setDescriptionDraft(generated); } catch (e) { if (request === generationRequest.current && !controller.signal.aborted) setError(failureMessage(e, 'providerWorkspace.serviceEditor.generateDescriptionFailed')); } finally { if (request === generationRequest.current) { generationFlight.current = false; generationController.current = null; setGenerating(false); } } };
  const save = async () => { if (flight.current || pricingLoading || !pricingReady || !draft.categoryId || !draft.description.trim()) return; if (draft.title.trim().length < 2) { setTitleInvalid(true); return; } const priceMinor = majorToMinorUnits(price, priceDigits); if (priceMinor === null || priceMinor <= 0) { setError({ key: 'providerWorkspace.quote.amountInvalid', values: { digits: priceDigits } }); return; } const payload = { ...draft, skills: parseSkills(skills), priceMinor, pricing }; flight.current = true; setBusy(true); setError(null); try { const result = editing ? await providerApi.updateService(editing.id, payload) : await providerApi.createService(payload); const service = result.service; pricingRequest.current++; resetGeneration(); setData((current) => current ? { ...current, services: editing ? current.services.map((item) => item.id === service.id ? service : item) : [service, ...current.services] } : current); setEditing(null); setDraft((current) => ({ ...blank(), categoryId: current.categoryId, currency: current.currency })); setSkills(''); setTitleInvalid(false); setPrice(''); setPricing(defaultPricing()); setPricingOpen(false); setPricingReady(true); setPricingError(false); } catch (e) { setError(note(e)); } finally { flight.current = false; setBusy(false); } };
  const edit = (service: Service) => { resetGeneration(); setEditing(service); setDraft({ categoryId: service.categoryId, title: service.title, description: service.description, priceMinor: service.priceMinor, currency: service.currency, skills: service.skills, status: service.status }); setSkills(service.skills.join(', ')); setTitleInvalid(false); setPrice(priceText(service.priceMinor, service.currency)); setPricingOpen(false); setError(null); void loadPricing(service.id); };
  const cancelEdit = () => { pricingRequest.current++; resetGeneration(); setEditing(null); setDraft((x) => ({ ...blank(), categoryId: x.categoryId, currency: x.currency })); setSkills(''); setTitleInvalid(false); setPrice(''); setPricing(defaultPricing()); setPricingOpen(false); setPricingLoading(false); setPricingReady(true); setPricingError(false); setError(null); };
  if (!data) return <SafeAreaView style={s.safe}><View style={s.state}><Text>{error ? userMessageText(error) : t('providerWorkspace.services.loading')}</Text></View></SafeAreaView>;
  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: tabBarHeight + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <Text style={s.eyebrow}>{t('providerWorkspace.mobile.kicker')}</Text>
        <Text style={s.title}>{t('providerWorkspace.serviceEditor.title')}</Text>
        {error ? <Text style={s.error}>{userMessageText(error)}</Text> : null}
        <View style={s.card}>
          <Text style={s.heading}>{editing ? t('providerWorkspace.serviceForm.editTitle') : t('providerWorkspace.dashboard.addService')}</Text>
          <Text style={s.label}>{t('providerWorkspace.serviceForm.category')}</Text>
          <ScrollView horizontal contentContainerStyle={s.chips} showsHorizontalScrollIndicator={false}>
            {data.categories.map((category) => (
              <Pressable key={category.id} onPress={() => setDraft((current) => ({ ...current, categoryId: category.id }))} style={[s.chip, draft.categoryId === category.id && s.chipSelected]}>
                <Text style={draft.categoryId === category.id ? s.chipOn : s.chipOff}>{categoryLabel(category.name, category.slug)}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <Input
            error={titleInvalid ? t('errors.field.title') : undefined}
            label={t('providerWorkspace.serviceEditor.serviceTitle')}
            value={draft.title}
            onChangeText={(title) => { setDraft((current) => ({ ...current, title })); setTitleInvalid(false); }}
          />
          <Input label={t('providerWorkspace.serviceForm.description')} multiline value={draft.description} onChangeText={(description) => setDraft((current) => ({ ...current, description }))} />
          <Pressable accessibilityRole="button" disabled={busy || generating} onPress={() => void generateDescription()} style={[s.aiButton, (busy || generating) && s.dim]}>
            <Text style={s.link}>{generating ? t('providerWorkspace.serviceForm.generating') : descriptionDraft ? t('providerWorkspace.serviceForm.regenerateDescription') : t('providerWorkspace.serviceForm.generateDescription')}</Text>
          </Pressable>
          <Text style={s.hint}>{t('providerWorkspace.serviceForm.generateHint')}</Text>
          {descriptionDraft ? (
            <View style={s.draftCard}>
              <Text style={s.draftTitle}>{t('providerWorkspace.serviceForm.draftTitle')}</Text>
              <Text style={s.copy}>{descriptionDraft.description}</Text>
              <View style={s.draftActions}>
                <Pressable accessibilityRole="button" onPress={() => { setDraft((current) => ({ ...current, description: descriptionDraft.description })); setDescriptionDraft(null); }} style={s.draftUse}>
                  <Text style={s.primaryText}>{t('providerWorkspace.serviceForm.useDraft')}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => setDescriptionDraft(null)} style={s.draftDiscard}>
                  <Text style={s.link}>{t('providerWorkspace.serviceForm.discardDraft')}</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          <Text style={s.label}>{t('providerWorkspace.serviceEditor.currency')}</Text>
          <ScrollView horizontal contentContainerStyle={s.chips} showsHorizontalScrollIndicator={false}>
            {SUPPORTED_CURRENCIES.map((code) => (
              <Pressable key={code} accessibilityRole="button" accessibilityState={{ selected: draft.currency === code }} onPress={() => setDraft((current) => ({ ...current, currency: code }))} style={[s.chip, draft.currency === code && s.chipSelected]}>
                <Text style={draft.currency === code ? s.chipOn : s.chipOff}>{code}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <Input label={t('providerWorkspace.serviceEditor.price', { currency: draft.currency })} value={price} keyboardType={priceDigits ? 'decimal-pad' : 'number-pad'} onChangeText={setPrice} />
          <View style={s.pricingSection}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: pricingOpen }} onPress={() => setPricingOpen((open) => !open)} style={s.pricingHeader}>
              <Text style={s.pricingTitle}>{t('providerWorkspace.serviceForm.priceDetails')}</Text>
              <Text style={s.pricingToggle}>{pricingOpen ? '−' : '+'}</Text>
            </Pressable>
            {pricingLoading ? <Text style={s.hint}>{t('providerWorkspace.serviceEditor.loadingPriceDetails')}</Text> : null}
            {pricingOpen ? (
              <View style={s.pricingBody}>
                <Text style={s.hint}>{t('providerWorkspace.serviceForm.priceDetailsHint')}</Text>
                <Text style={s.label}>{t('providerWorkspace.serviceForm.priceBasis')}</Text>
                {PRICE_BASIS_OPTIONS.map((option) => {
                  const selected = pricing.priceKind === option.priceKind && pricing.unit === option.unit;
                  return (
                    <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => setPricing((current) => ({ ...current, priceKind: option.priceKind, unit: option.unit }))} style={[s.pricingOption, selected && s.pricingOptionSelected]}>
                      <Text style={selected ? s.chipOn : s.chipOff}>{t(`providerWorkspace.serviceForm.priceBasisOptions.${option.value}`)}</Text>
                    </Pressable>
                  );
                })}
                <Text style={s.label}>{t('providerWorkspace.serviceForm.priceIncludes')}</Text>
                {INCLUSIONS.map((item) => (
                  <View key={item} style={s.inclusionRow}>
                    <Text style={s.inclusionLabel}>{t(`providerWorkspace.serviceForm.inclusions.${item}`)}</Text>
                    <Switch value={pricing.inclusions[item]} onValueChange={(value) => setPricing((current) => ({ ...current, inclusions: { ...current.inclusions, [item]: value } }))} trackColor={{ false: colors.border, true: colors.primarySoft }} thumbColor={pricing.inclusions[item] ? colors.primary : colors.muted} />
                  </View>
                ))}
                {pricingError && editing ? (
                  <Pressable accessibilityRole="button" onPress={() => void loadPricing(editing.id)} style={s.retryButton}>
                    <Text style={s.link}>{t('providerWorkspace.serviceEditor.retryPriceDetails')}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
          <Input label={t('providerWorkspace.serviceForm.skills')} placeholder={t('providerWorkspace.serviceForm.skillsPlaceholder')} value={skills} onChangeText={setSkills} />
          <Text style={s.hint}>{t('providerWorkspace.serviceForm.skillsHint')}</Text>
          <Text style={s.label}>{t('providerWorkspace.serviceForm.listingStatus')}</Text>
          <View style={s.statusRow}>
            {SERVICE_STATUSES.map((status) => (
              <Pressable key={status} accessibilityRole="radio" accessibilityState={{ checked: draft.status === status }} onPress={() => setDraft((current) => ({ ...current, status }))} style={[s.chip, draft.status === status && s.chipSelected]}>
                <Text style={draft.status === status ? s.chipOn : s.chipOff}>{t(`providerWorkspace.serviceStatus.${status}`)}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable disabled={busy || pricingLoading || !pricingReady} onPress={() => void save()} style={[s.primary, (busy || pricingLoading || !pricingReady) && s.dim]}>
            <Text style={s.primaryText}>{busy ? t('providerWorkspace.common.saving') : editing ? t('providerWorkspace.serviceForm.save') : t('providerWorkspace.dashboard.addService')}</Text>
          </Pressable>
          {editing ? (
            <Pressable hitSlop={10} onPress={cancelEdit}>
              <Text style={s.link}>{t('providerWorkspace.serviceEditor.cancelEdit')}</Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={s.heading}>{t('providerWorkspace.serviceEditor.yourServices')}</Text>
        {data.services.map((service) => (
          <View key={service.id} style={s.card}>
            <View style={s.row}>
              <View style={s.grow}>
                <Text style={s.serviceTitle}>{service.title}</Text>
                <Text style={s.statusText}>{t(`providerWorkspace.serviceStatus.${service.status}`)}</Text>
                <Text style={s.copy}>{service.description}</Text>
                <Text style={s.price}>{formatMoney(service.priceMinor, service.currency)}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t('providerWorkspace.serviceEditor.editService', { title: service.title })} hitSlop={12} onPress={() => edit(service)} style={({ pressed }) => [s.editButton, pressed && s.editButtonPressed]}>
                <Text style={s.link}>{t('providerWorkspace.services.edit')}</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
function Input({ error, label, multiline, ...props }: { error?: string; label: string; value: string; multiline?: boolean; keyboardType?: 'default' | 'number-pad' | 'decimal-pad'; placeholder?: string; onChangeText(value: string): void }) { return <View><Text style={s.label}>{label}</Text><TextInput {...props} multiline={multiline} style={[s.input, multiline && s.area, error && s.inputError]} />{error ? <Text style={s.fieldError}>{error}</Text> : null}</View>; }
const s = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.background }, content: { padding: spacing.lg, gap: spacing.md }, state: { flex: 1, justifyContent: 'center', alignItems: 'center' }, eyebrow: { color: colors.primary, fontWeight: '800', fontSize: 12, letterSpacing: 1 }, title: { color: colors.text, fontSize: 30, fontWeight: '800' }, heading: { color: colors.text, fontSize: 18, fontWeight: '800' }, card: { gap: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, padding: spacing.md, borderRadius: radius.md }, label: { color: colors.text, fontWeight: '700', fontSize: 13 }, input: { color: colors.text, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, borderRadius: radius.sm, padding: 11, marginTop: 4 }, inputError: { borderColor: colors.error }, fieldError: { color: colors.error, fontSize: 12, marginTop: spacing.xs }, area: { minHeight: 88, textAlignVertical: 'top' }, chips: { gap: spacing.xs }, statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }, chip: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 7 }, chipSelected: { backgroundColor: colors.primarySoft, borderColor: colors.primary }, chipOn: { color: colors.primary, fontWeight: '800' }, chipOff: { color: colors.text }, aiButton: { alignSelf: 'flex-start', borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primarySoft, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }, draftCard: { gap: spacing.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, borderRadius: radius.sm, padding: spacing.md }, draftTitle: { color: colors.text, fontWeight: '800', fontSize: 15 }, draftActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }, draftUse: { backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }, draftDiscard: { borderWidth: 1, borderColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }, pricingSection: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, paddingVertical: spacing.sm, gap: spacing.sm }, pricingHeader: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, pricingTitle: { color: colors.text, fontWeight: '800', fontSize: 15 }, pricingToggle: { color: colors.primary, fontWeight: '800', fontSize: 22 }, pricingBody: { gap: spacing.sm }, hint: { color: colors.muted, fontSize: 13, lineHeight: 18 }, pricingOption: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: 11 }, pricingOptionSelected: { backgroundColor: colors.primarySoft, borderColor: colors.primary }, inclusionRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }, inclusionLabel: { color: colors.text, flex: 1 }, retryButton: { alignSelf: 'flex-start', paddingVertical: spacing.xs }, primary: { backgroundColor: colors.primary, borderRadius: radius.sm, padding: 12, alignItems: 'center' }, primaryText: { color: colors.white, fontWeight: '800' }, row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }, grow: { flex: 1 }, editButton: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm, backgroundColor: colors.primarySoft }, editButtonPressed: { opacity: 0.65 }, serviceTitle: { color: colors.text, fontWeight: '800', fontSize: 16 }, statusText: { color: colors.muted, fontSize: 12, fontWeight: '800' }, copy: { color: colors.muted, lineHeight: 20 }, price: { color: colors.primary, fontWeight: '800' }, link: { color: colors.primary, fontWeight: '800' }, error: { color: colors.error }, dim: { opacity: 0.6 } });
