import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';

import { businessDate, formatPreference, preferredInterval, TIME_WINDOWS, windowAvailable } from '@/src/utils/quotePreference';
import { createQuoteSubmission } from '@/src/utils/quoteSubmission';
import { initialDraft, validateQuoteRequestDraft, buildServiceRequestPayload, type RequestDraft } from '@/src/utils/quoteRequest';
import { ApiError } from '@/src/api/client';
import { marketplaceApi } from '@/src/api/marketplace';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import i18n, { formatLocale } from '@/src/i18n';
import { createRequestSheetStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { ProviderProfile, Service, ServiceArea } from '@/src/types/marketplace';
import type {
  Location,
  ServiceRequest,
  ServiceRequestUrgency,
} from '@/src/types/serviceRequests';
import { messageForError } from '@/src/utils/errors';
import { formatDate, formatMoney, formatNumber } from '@/src/utils/format';
import { urgencyLabel } from '@/src/utils/requestLabels';

interface CreateServiceRequestSheetProps {
  categoryName: string;
  provider: ProviderProfile;
  service: Service;
  serviceAreas: ServiceArea[];
  visible: boolean;
  onClose(): void;
  onCreated(request: ServiceRequest): void;
}

type PendingAttachment = { key: string; uri: string; name: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4'; size: number; status: 'pending' | 'failed' | 'uploaded' };

// Values are translation keys; they are translated when shown so they follow a language switch.
type DraftErrors = Partial<Record<keyof RequestDraft | 'service' | 'submit', string>>;

// A failed submission keeps the original error, so its text is built at render time.
type SubmitFailure = { error: unknown; stage: 'uploads' | 'unconfirmed' | 'failed'; cooldown: boolean };

// These values are sent to the API; only the label shown is translated.
const URGENCY_OPTIONS: ServiceRequestUrgency[] = ['low', 'normal', 'high', 'emergency'];

function datePickerValue(value: string) {
  return new Date(preferredInterval(value || businessDate(), '12:00')!.preferredStartAt);
}

function formatLocation(location: Location) {
  return [location.address, location.district, location.city].filter(Boolean).join(', ');
}

// The draft keeps the canonical YYYY-MM-DD business date; this only formats it for display.
function formatPreferredDate(date: string) {
  return formatDate(`${date}T12:00:00Z`, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) || date;
}

function submitFailureText(failure: SubmitFailure) {
  const detail = messageForError(failure.error);
  if (failure.stage === 'uploads') return i18n.t('requests.createSheet.uploadsFailed', { error: detail });
  if (failure.stage === 'unconfirmed') return i18n.t('requests.createSheet.unconfirmed', { error: detail });
  return failure.cooldown ? `${detail} ${i18n.t('requests.createSheet.retryAfter')}` : detail;
}

function FieldError({ messageKey }: { messageKey?: string }) {
  const { t } = useTranslation();
  return messageKey ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.fieldError}>{t(messageKey)}</Text> : null;
}

function SubmitError({ failure }: { failure: SubmitFailure | null }) {
  useTranslation(); // rerenders the message when the language changes
  return failure ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.fieldError}>{submitFailureText(failure)}</Text> : null;
}

export function CreateServiceRequestSheet(props: CreateServiceRequestSheetProps) {
  // Closing discards the draft, as before; stable service identity avoids resets on parent renders.
  return props.visible ? <CreateServiceRequestSheetContent key={`${props.service.id}-${props.provider.id}`} {...props} /> : null;
}

function CreateServiceRequestSheetContent({
  categoryName,
  provider,
  service,
  serviceAreas,
  visible,
  onClose,
  onCreated,
}: CreateServiceRequestSheetProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<RequestDraft>(() => initialDraft(service));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [submitFailure, setSubmitFailure] = useState<SubmitFailure | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [locationsStatus, setLocationsStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [locationReloadKey, setLocationReloadKey] = useState(0);
  const submission = useRef(createQuoteSubmission(serviceRequestsApi.create, serviceRequestsApi.uploadAttachment, file => `${file.uri}-${file.name}-${file.mimeType}`));
  const [step, setStep] = useState<'form' | 'review'>('form');
  const [submitting, setSubmitting] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const createdRequestId = submission.current.createdId;
  const editLocked = submitting || submission.current.locked;

  const [pickerField, setPickerField] = useState<'date' | null>(null);

  const [locationMenuOpen, setLocationMenuOpen] = useState(false);
  const locationOptions = useMemo(() => {
    if (serviceAreas.length > 0) {
      return Array.from(
        new Map(
          // An empty label is shown as the translated "Service area" fallback.
          serviceAreas.map((area) => [
            area.locationId,
            {
              id: area.locationId,
              label: [area.location?.district, area.location?.city]
                .filter(Boolean)
                .join(', '),
            },
          ]),
        ).values(),
      );
    }

    return locations.map((location) => ({
      id: location.id,
      label: formatLocation(location),
    }));
  }, [locations, serviceAreas]);

  useEffect(() => {
    if (!visible) return undefined;

    if (serviceAreas.length > 0) {
      setLocationsStatus('ready');
      return undefined;
    }

    const controller = new AbortController();
    setLocationsStatus('loading');
    marketplaceApi
      .locations(controller.signal)
      .then(({ locations: nextLocations }) => {
        setLocations(nextLocations);
        setLocationsStatus('ready');
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        setLocationsStatus('error');
      });
    return () => controller.abort();
  }, [locationReloadKey, serviceAreas.length, visible]);

  const optionLabel = (label: string) => label || t('requests.createSheet.serviceArea');
  const selectedLocation = locationOptions.find((option) => option.id === draft.locationId);

  const updateDraft = <Key extends keyof RequestDraft>(
    key: Key,
    value: RequestDraft[Key],
  ) => {
    if (!submission.current.edit()) return;
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined, submit: undefined }));
    setSubmitFailure(null);
  };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && !submission.current.locked && draft.preferredWindow && !windowAvailable(draft.preferredDate, draft.preferredWindow)) {
        submission.current.edit();
        setDraft(current => ({ ...current, preferredWindow: '' }));
        setErrors({ preferredWindow: 'requests.createSheet.validation.windowStarted' });
        setSubmitFailure(null);
        setStep('form');
      }
    });
    return () => subscription.remove();
  }, [draft]);

  const handlePickerChange = (event: DateTimePickerEvent, value?: Date) => {
    if (Platform.OS === 'android') setPickerField(null);
    if (event.type === 'dismissed' || !value) return;
    if (!submission.current.edit()) return;
    const preferredDate = businessDate(value);
    setDraft(current => ({ ...current, preferredDate, preferredWindow: windowAvailable(preferredDate, current.preferredWindow) ? current.preferredWindow : '' }));
    setErrors(current => ({ ...current, preferredDate: undefined, preferredWindow: undefined }));
  };
  const validate = () => {
    const nextErrors = validateQuoteRequestDraft(service, provider.id, draft, locationOptions.map(item => item.id));
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };
  const continueToReview = () => { if (validate()) { setPickerField(null); setStep('review'); } };
  const submit = async () => {
    if (submission.current.busy) return;
    if (!submission.current.locked && !validate()) { setStep('form'); return; }
    setSubmitting(true);
    setErrors({});
    setSubmitFailure(null);
    try {
      const request = await submission.current.submit(
        () => buildServiceRequestPayload(service, provider.id, draft, locationOptions.map(item => item.id)), attachments,
      );
      if (request) onCreated(request);
    } catch (error) {
      setAttachments(current => current.map((entry, index) => ({ ...entry, status: index < submission.current.uploadedCount ? 'uploaded' : 'failed' })));
      setSubmitFailure({
        error,
        stage: submission.current.createdId ? 'uploads' : submission.current.locked ? 'unconfirmed' : 'failed',
        cooldown: error instanceof ApiError && error.status === 429,
      });
    } finally { setSubmitting(false); }
  };

  const chooseAttachments = async () => {
    if (submitting || createdRequestId || !submission.current.edit()) return;
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, quality: 1 });
    if (result.canceled) return;
    const supported = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4']);
    const next: PendingAttachment[] = [];
    for (const asset of result.assets) {
      const mimeType = asset.mimeType as PendingAttachment['mimeType'] | null;
      const size = asset.fileSize ?? 0;
      const key = `${asset.fileName ?? asset.uri}-${size}`;
      if (!mimeType || !supported.has(mimeType) || size > 5 * 1024 * 1024) { setErrors((current) => ({ ...current, submit: 'requests.createSheet.validation.attachmentsInvalid' })); continue; }
      next.push({ key, uri: asset.uri, name: asset.fileName || 'attachment', mimeType, size, status: 'pending' });
    }
    setAttachments((current) => { const merged = [...current, ...next.filter((item) => !current.some((existing) => existing.key === item.key))]; if (merged.length > 10) { setErrors((value) => ({ ...value, submit: 'requests.createSheet.validation.attachmentsTooMany' })); return current; } return merged; });
  };

  // Android uses its window resize behaviour; iOS needs explicit keyboard padding.
  const keyboardBehavior = Platform.OS === 'ios' ? 'padding' : undefined;

  return (
    <Modal
      animationType="slide"
      onRequestClose={() => {
        if (!submitting) onClose();
      }}
      statusBarTranslucent
      transparent
      visible={visible}>
      <View style={styles.overlay}>
        <Pressable
          accessibilityLabel={t('requests.createSheet.close')}
          disabled={submitting}
          onPress={onClose}
          style={styles.backdrop}
        />
        <KeyboardAvoidingView behavior={keyboardBehavior} style={styles.keyboardView}>
          <View style={styles.sheet}>
            <View style={styles.handle} />
            <View style={styles.header}>
              <Pressable
                accessibilityLabel={t('requests.createSheet.close')}
                disabled={submitting}
                hitSlop={10}
                onPress={onClose}
                style={styles.headerAction}>
                <MaterialIcons color={colors.text} name="close" size={25} />
              </Pressable>
              <View style={styles.headerCopy}>
                <Text style={styles.eyebrow}>{t('requests.createSheet.eyebrow').toLocaleUpperCase(formatLocale())}</Text>
                <Text accessibilityRole="header" style={styles.title}>{step === 'review' ? t('requests.createSheet.reviewTitle') : t('requests.createSheet.title')}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={editLocked}
                onPress={() => {
                  if (!submission.current.edit()) return;
                  setDraft(initialDraft(service));
                  setErrors({});
                  setSubmitFailure(null);
                  setAttachments([]);
                  setStep('form');
                  setPickerField(null);
                }}
                style={styles.resetButton}>
                <Text style={styles.resetText}>{t('requests.createSheet.reset')}</Text>
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              <View style={styles.summaryCard}>
                <View style={styles.summaryIcon}>
                  <MaterialIcons color={colors.primary} name="home-repair-service" size={25} />
                </View>
                <View style={styles.summaryCopy}>
                  <Text style={styles.summaryCategory}>{categoryName.toLocaleUpperCase(formatLocale())}</Text>
                  <Text numberOfLines={2} style={styles.summaryService}>
                    {service.title}
                  </Text>
                  <Text style={styles.summaryProvider}>{provider.businessName}</Text>
                </View>
                <View style={styles.summaryPriceBox}>
                  <Text style={styles.summaryPriceLabel}>{t('requests.shared.listedPrice')}</Text>
                  <Text style={styles.summaryPrice}>
                    {formatMoney(service.priceMinor, service.currency)}
                  </Text>
                </View>
              </View>

              <FieldError messageKey={errors.service} />
              {step === 'review' ? <View style={styles.section}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>{t('requests.createSheet.preferredWindowHeading')}</Text>
                <Text style={styles.sectionHint}>{formatPreference(draft.preferredDate, draft.preferredWindow)}</Text>
                <Text style={styles.sectionHint}>{t('requests.createSheet.windowHint')}</Text>
                <Text style={styles.fieldLabel}>{t('requests.shared.serviceLocation')}</Text>
                <Text style={styles.sectionHint}>{selectedLocation ? optionLabel(selectedLocation.label) : ''}</Text>
                <Text style={styles.fieldLabel}>{t('requests.createSheet.urgency')}</Text><Text style={styles.sectionHint}>{urgencyLabel(draft.urgency)}</Text>
                <Text style={styles.fieldLabel}>{t('requests.createSheet.attachments')}</Text>
                {attachments.length ? attachments.map(item => <Text key={item.key} style={styles.sectionHint}>{item.name}{item.status === 'uploaded' ? ` · ${t('requests.createSheet.uploaded')}` : ''}</Text>) : <Text style={styles.sectionHint}>{t('requests.createSheet.noneSelected')}</Text>}
                <Text style={styles.sectionHint}>{t('requests.createSheet.disclosure')}</Text>
              </View> : <>
              <View style={styles.section}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>{t('requests.createSheet.dateTimeHeading')}</Text>
                <Text style={styles.fieldLabel}>{t('requests.createSheet.preferredDate')}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={t('requests.createSheet.preferredDate')} onPress={() => setPickerField('date')} style={[styles.input, errors.preferredDate && styles.inputError]}>
                  <Text style={styles.choiceChipText}>{draft.preferredDate ? formatPreferredDate(draft.preferredDate) : t('requests.createSheet.chooseDate')}</Text>
                </Pressable>
                <FieldError messageKey={errors.preferredDate} />
                <Text style={styles.fieldLabel}>{t('requests.createSheet.preferredWindow')}</Text>
                <Text style={styles.sectionHint}>{!draft.preferredDate ? `${t('requests.createSheet.chooseDateFirst')} ` : ''}{t('requests.createSheet.windowHint')} {t('requests.createSheet.sydneyTime')}</Text>
                <View accessibilityRole="radiogroup" accessibilityLabel={t('requests.createSheet.preferredWindow')}>
                  {TIME_WINDOWS.map(option => {
                    const selected = draft.preferredWindow === option.value;
                    const disabled = !windowAvailable(draft.preferredDate, option.value);
                    return <Pressable key={option.value} accessibilityRole="radio" accessibilityLabel={option.label} accessibilityState={{ checked: selected, disabled }} disabled={disabled} onPress={() => updateDraft('preferredWindow', option.value)} style={[styles.inlineState, { minHeight: 48 }, selected && styles.choiceChipSelected, disabled && styles.submitButtonDisabled]}>
                      <MaterialIcons name={selected ? 'radio-button-checked' : 'radio-button-unchecked'} size={22} color={selected ? colors.white : colors.primary} />
                      <Text style={[styles.choiceChipText, selected && styles.choiceChipTextSelected]}>{option.label}{draft.preferredDate && disabled ? ` ${t('requests.createSheet.unavailable')}` : ''}</Text>
                    </Pressable>;
                  })}
                </View>
                <FieldError messageKey={errors.preferredWindow} />
                {pickerField ? <>
                  <DateTimePicker display={Platform.OS === 'ios' ? 'inline' : 'calendar'} mode="date" timeZoneName="Australia/Sydney" minimumDate={datePickerValue(businessDate())} onChange={handlePickerChange} value={datePickerValue(draft.preferredDate)} />
                  {Platform.OS === 'ios' ? <Pressable accessibilityRole="button" onPress={() => setPickerField(null)} style={styles.resetButton}><Text style={styles.resetText}>{t('requests.createSheet.done')}</Text></Pressable> : null}
                </> : null}
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>{t('requests.createSheet.locationHeading')}</Text>
                {locationsStatus === 'loading' ? (
                  <View style={styles.inlineState}>
                    <ActivityIndicator color={colors.primary} />
                    <Text style={styles.inlineStateText}>{t('requests.createSheet.loadingLocations')}</Text>
                  </View>
                ) : locationsStatus === 'error' ? (
                  <View style={styles.inlineState}>
                    <Text style={styles.inlineStateText}>{t('requests.createSheet.locationsUnavailable')}</Text>
                    <Pressable accessibilityRole="button" onPress={() => setLocationReloadKey((value) => value + 1)}>
                      <Text style={styles.inlineRetry}>{t('requests.createSheet.retry')}</Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    <Pressable
                      accessibilityLabel={t('requests.shared.serviceLocation')}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: locationMenuOpen }}
                      onPress={() => setLocationMenuOpen((current) => !current)}
                      style={styles.inlineState}>
                      <MaterialIcons
                        color={colors.primary}
                        name="location-on"
                        size={20}
                      />

                      <Text numberOfLines={1} style={styles.inlineStateText}>
                        {selectedLocation
                          ? optionLabel(selectedLocation.label)
                          : t('requests.createSheet.chooseLocation')}
                      </Text>

                      <MaterialIcons
                        color={colors.muted}
                        name={
                          locationMenuOpen
                            ? 'keyboard-arrow-up'
                            : 'keyboard-arrow-down'
                        }
                        size={24}
                      />
                    </Pressable>

                    {locationMenuOpen ? (
                      <View style={styles.locationOptions}>
                        {locationOptions.map((option) => {
                          const selected = draft.locationId === option.id;

                          return (
                            <Pressable
                              accessibilityRole="button"
                              key={option.id}
                              onPress={() => {
                                updateDraft('locationId', option.id);
                                setLocationMenuOpen(false);
                              }}
                              style={[
                                styles.inlineState,
                                selected && styles.choiceChipSelected,
                              ]}>
                              <Text
                                style={[
                                  styles.inlineStateText,
                                  selected && styles.choiceChipTextSelected,
                                ]}>
                                {optionLabel(option.label)}
                              </Text>

                              {selected ? (
                                <MaterialIcons
                                  color={colors.white}
                                  name="check"
                                  size={20}
                                />
                              ) : null}
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                  </>
                )}
                <FieldError messageKey={errors.locationId} />
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>{t('requests.createSheet.urgencyHeading')}</Text>
                <View style={styles.chipWrap}>
                  {URGENCY_OPTIONS.map((value) => {
                    const selected = draft.urgency === value;
                    return (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        key={value}
                        onPress={() => updateDraft('urgency', value)}
                        style={[styles.choiceChip, selected && styles.choiceChipSelected]}>
                        <Text
                          style={[
                            styles.choiceChipText,
                            selected && styles.choiceChipTextSelected,
                          ]}>
                          {urgencyLabel(value)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>{t('requests.createSheet.attachmentsHeading')}</Text><Text style={styles.sectionHint}>{t('requests.createSheet.attachmentsHelp')}</Text>
                <Pressable accessibilityRole="button" disabled={submitting || Boolean(createdRequestId)} onPress={() => void chooseAttachments()} style={styles.inlineState}><MaterialIcons color={colors.primary} name="attach-file" size={20} /><Text style={styles.inlineStateText}>{t('requests.createSheet.chooseFiles')}</Text></Pressable>
                {attachments.map((item) => <View key={item.key} style={styles.inlineState}><MaterialIcons color={colors.primary} name={item.mimeType.startsWith('video/') ? 'videocam' : 'image'} size={20} /><Text numberOfLines={1} style={styles.inlineStateText}>{item.name} · {t('requests.createSheet.fileSize', { size: formatNumber(item.size / 1024 / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}{item.status === 'failed' ? ` · ${t('requests.createSheet.failed')}` : item.status === 'uploaded' ? ` · ${t('requests.createSheet.uploaded')}` : ''}</Text>{!submitting && !createdRequestId ? <Pressable accessibilityRole="button" onPress={() => { if (submission.current.edit()) setAttachments((current) => current.filter((entry) => entry.key !== item.key)); }}><Text style={styles.inlineRetry}>{t('requests.createSheet.remove')}</Text></Pressable> : null}</View>)}
                {createdRequestId && attachments.some((item) => item.status !== 'uploaded') ? <Text style={styles.sectionHint}>{t('requests.createSheet.uploadingAttachments')}</Text> : null}
              </View>

              </>}
              <FieldError messageKey={errors.submit} />
              <SubmitError failure={submitFailure} />
            </ScrollView>

            <View
              style={[
                styles.footer,
                { paddingBottom: Math.max(insets.bottom, spacing.md) },
              ]}>
              {step === 'review' ? <Pressable accessibilityRole="button" disabled={editLocked} onPress={() => setStep('form')} style={styles.resetButton}><Text style={styles.resetText}>{t('requests.createSheet.backToEdit')}</Text></Pressable> : null}
              <Pressable
                accessibilityRole="button"
                disabled={submitting || locationsStatus !== 'ready'}
                onPress={step === 'form' ? continueToReview : submit}
                style={({ pressed }) => [
                  styles.submitButton,
                  (submitting || locationsStatus !== 'ready') && styles.submitButtonDisabled,
                  pressed && !submitting && styles.submitButtonPressed,
                ]}>
                {submitting ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <>
                    <Text style={styles.submitButtonText}>{step === 'form' ? t('requests.createSheet.continue') : errors.submit || submitFailure ? t('requests.createSheet.retrySubmission') : t('requests.createSheet.submit')}</Text>
                    <MaterialIcons color={colors.white} name="arrow-forward" size={20} />
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}
