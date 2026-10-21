import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState, useMemo, useRef } from 'react';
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

import { businessDate, formatPreference, preferredInterval, TIME_WINDOWS, WINDOW_HINT, windowAvailable } from '@/src/utils/quotePreference';
import { createQuoteSubmission } from '@/src/utils/quoteSubmission';
import { initialDraft, validateQuoteRequestDraft, buildServiceRequestPayload, type RequestDraft } from '@/src/utils/quoteRequest';
import { ApiError } from '@/src/api/client';
import { marketplaceApi } from '@/src/api/marketplace';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { createRequestSheetStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { ProviderProfile, Service, ServiceArea } from '@/src/types/marketplace';
import type {
  Location,
  ServiceRequest,
  ServiceRequestUrgency,
} from '@/src/types/serviceRequests';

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

type DraftErrors = Partial<Record<keyof RequestDraft | 'service' | 'submit', string>>;

const URGENCY_OPTIONS: { label: string; value: ServiceRequestUrgency }[] = [
  { label: 'Low', value: 'low' },
  { label: 'Normal', value: 'normal' },
  { label: 'High', value: 'high' },
  { label: 'Emergency', value: 'emergency' },
];

function datePickerValue(value: string) {
  return new Date(preferredInterval(value || businessDate(), '12:00')!.preferredStartAt);
}

function formatPrice(amountMinor: number, currency: string) {
  try {
    return new Intl.NumberFormat('en-AU', { style: 'currency', currency }).format(
      amountMinor / 100,
    );
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(2)}`;
  }
}

function formatLocation(location: Location) {
  return [location.address, location.district, location.city].filter(Boolean).join(', ');
}

function FieldError({ message }: { message?: string }) {
  return message ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.fieldError}>{message}</Text> : null;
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
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<RequestDraft>(() => initialDraft(service));
  const [errors, setErrors] = useState<DraftErrors>({});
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
          serviceAreas.map((area) => [
            area.locationId,
            {
              id: area.locationId,
              label:
                [area.location?.district, area.location?.city]
                  .filter(Boolean)
                  .join(', ') || 'Service area',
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

  const updateDraft = <Key extends keyof RequestDraft>(
    key: Key,
    value: RequestDraft[Key],
  ) => {
    if (!submission.current.edit()) return;
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined, submit: undefined }));
  };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && !submission.current.locked && draft.preferredWindow && !windowAvailable(draft.preferredDate, draft.preferredWindow)) {
        submission.current.edit();
        setDraft(current => ({ ...current, preferredWindow: '' }));
        setErrors({ preferredWindow: 'This window has already started. Choose another window.' });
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
    try {
      const request = await submission.current.submit(
        () => buildServiceRequestPayload(service, provider.id, draft, locationOptions.map(item => item.id)), attachments,
      );
      if (request) onCreated(request);
    } catch (error) {
      setAttachments(current => current.map((entry, index) => ({ ...entry, status: index < submission.current.uploadedCount ? 'uploaded' : 'failed' })));
      const detail = error instanceof Error ? error.message : 'Unable to submit the request.';
      const cooldown = error instanceof ApiError && error.status === 429 ? ' Wait for the Retry-After cooldown, then retry manually.' : '';
      setErrors({ submit: submission.current.createdId
        ? `Your request was submitted. ${detail} Retry to upload only the remaining attachments.`
        : submission.current.locked ? `${detail} The creation result is unconfirmed. Retry this unchanged submission to recover it safely.`
          : `${detail}${cooldown}` });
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
      if (!mimeType || !supported.has(mimeType) || size > 5 * 1024 * 1024) { setErrors((current) => ({ ...current, submit: 'Attachments must be JPEG, PNG, WebP, or MP4 and no larger than 5 MiB.' })); continue; }
      next.push({ key, uri: asset.uri, name: asset.fileName || 'attachment', mimeType, size, status: 'pending' });
    }
    setAttachments((current) => { const merged = [...current, ...next.filter((item) => !current.some((existing) => existing.key === item.key))]; if (merged.length > 10) { setErrors((value) => ({ ...value, submit: 'You can attach up to 10 files.' })); return current; } return merged; });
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
          accessibilityLabel="Close create request"
          disabled={submitting}
          onPress={onClose}
          style={styles.backdrop}
        />
        <KeyboardAvoidingView behavior={keyboardBehavior} style={styles.keyboardView}>
          <View style={styles.sheet}>
            <View style={styles.handle} />
            <View style={styles.header}>
              <Pressable
                accessibilityLabel="Close create request"
                disabled={submitting}
                hitSlop={10}
                onPress={onClose}
                style={styles.headerAction}>
                <MaterialIcons color={colors.text} name="close" size={25} />
              </Pressable>
              <View style={styles.headerCopy}>
                <Text style={styles.eyebrow}>SERVICE REQUEST</Text>
                <Text accessibilityRole="header" style={styles.title}>{step === 'review' ? 'Review your request' : 'Request a quote'}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={editLocked}
                onPress={() => {
                  if (!submission.current.edit()) return;
                  setDraft(initialDraft(service));
                  setErrors({});
                  setAttachments([]);
                  setStep('form');
                  setPickerField(null);
                }}
                style={styles.resetButton}>
                <Text style={styles.resetText}>Reset</Text>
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
                  <Text style={styles.summaryCategory}>{categoryName}</Text>
                  <Text numberOfLines={2} style={styles.summaryService}>
                    {service.title}
                  </Text>
                  <Text style={styles.summaryProvider}>{provider.businessName}</Text>
                </View>
                <View style={styles.summaryPriceBox}>
                  <Text style={styles.summaryPriceLabel}>Listed price</Text>
                  <Text style={styles.summaryPrice}>
                    {formatPrice(service.priceMinor, service.currency)}
                  </Text>
                </View>
              </View>

              <FieldError message={errors.service} />
              {step === 'review' ? <View style={styles.section}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>Preferred date and time window</Text>
                <Text style={styles.sectionHint}>{formatPreference(draft.preferredDate, draft.preferredWindow)}</Text>
                <Text style={styles.sectionHint}>{WINDOW_HINT}</Text>
                <Text style={styles.fieldLabel}>Service location</Text>
                <Text style={styles.sectionHint}>{locationOptions.find(item => item.id === draft.locationId)?.label}</Text>
                <Text style={styles.fieldLabel}>Urgency</Text><Text style={styles.sectionHint}>{draft.urgency}</Text>
                <Text style={styles.fieldLabel}>Site photos or video</Text>
                {attachments.length ? attachments.map(item => <Text key={item.key} style={styles.sectionHint}>{item.name}{item.status === 'uploaded' ? ' · Uploaded' : ''}</Text>) : <Text style={styles.sectionHint}>None selected</Text>}
                <Text style={styles.sectionHint}>This request will be sent to the provider shown above.</Text>
              </View> : <>
              <View style={styles.section}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>01 · Preferred date and time</Text>
                <Text style={styles.fieldLabel}>Preferred date</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Preferred date" onPress={() => setPickerField('date')} style={[styles.input, errors.preferredDate && styles.inputError]}>
                  <Text style={styles.choiceChipText}>{draft.preferredDate || 'Choose date'}</Text>
                </Pressable>
                <FieldError message={errors.preferredDate} />
                <Text style={styles.fieldLabel}>Preferred time window</Text>
                <Text style={styles.sectionHint}>{!draft.preferredDate ? 'Choose a preferred date first. ' : ''}{WINDOW_HINT} All times are in Australia/Sydney.</Text>
                <View accessibilityRole="radiogroup" accessibilityLabel="Preferred time window">
                  {TIME_WINDOWS.map(option => {
                    const selected = draft.preferredWindow === option.value;
                    const disabled = !windowAvailable(draft.preferredDate, option.value);
                    return <Pressable key={option.value} accessibilityRole="radio" accessibilityLabel={option.label} accessibilityState={{ checked: selected, disabled }} disabled={disabled} onPress={() => updateDraft('preferredWindow', option.value)} style={[styles.inlineState, { minHeight: 48 }, selected && styles.choiceChipSelected, disabled && styles.submitButtonDisabled]}>
                      <MaterialIcons name={selected ? 'radio-button-checked' : 'radio-button-unchecked'} size={22} color={selected ? colors.white : colors.primary} />
                      <Text style={[styles.choiceChipText, selected && styles.choiceChipTextSelected]}>{option.label}{draft.preferredDate && disabled ? ' (unavailable)' : ''}</Text>
                    </Pressable>;
                  })}
                </View>
                <FieldError message={errors.preferredWindow} />
                {pickerField ? <>
                  <DateTimePicker display={Platform.OS === 'ios' ? 'inline' : 'calendar'} mode="date" timeZoneName="Australia/Sydney" minimumDate={datePickerValue(businessDate())} onChange={handlePickerChange} value={datePickerValue(draft.preferredDate)} />
                  {Platform.OS === 'ios' ? <Pressable accessibilityRole="button" onPress={() => setPickerField(null)} style={styles.resetButton}><Text style={styles.resetText}>Done</Text></Pressable> : null}
                </> : null}
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>02 · Service location</Text>
                {locationsStatus === 'loading' ? (
                  <View style={styles.inlineState}>
                    <ActivityIndicator color={colors.primary} />
                    <Text style={styles.inlineStateText}>Loading locations…</Text>
                  </View>
                ) : locationsStatus === 'error' ? (
                  <View style={styles.inlineState}>
                    <Text style={styles.inlineStateText}>Locations are unavailable.</Text>
                    <Pressable onPress={() => setLocationReloadKey((value) => value + 1)}>
                      <Text style={styles.inlineRetry}>Retry</Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setLocationMenuOpen((current) => !current)}
                      style={styles.inlineState}>
                      <MaterialIcons
                        color={colors.primary}
                        name="location-on"
                        size={20}
                      />

                      <Text numberOfLines={1} style={styles.inlineStateText}>
                        {locationOptions.find(
                          (option) => option.id === draft.locationId,
                        )?.label ?? 'Choose a service location'}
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
                                {option.label}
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
                <FieldError message={errors.locationId} />
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>03 · Urgency</Text>
                <View style={styles.chipWrap}>
                  {URGENCY_OPTIONS.map((option) => {
                    const selected = draft.urgency === option.value;
                    return (
                      <Pressable
                        accessibilityRole="button"
                        key={option.value}
                        onPress={() => updateDraft('urgency', option.value)}
                        style={[styles.choiceChip, selected && styles.choiceChipSelected]}>
                        <Text
                          style={[
                            styles.choiceChipText,
                            selected && styles.choiceChipTextSelected,
                          ]}>
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>04 · Site photos or video</Text><Text style={styles.sectionHint}>Optional · JPEG, PNG, WebP or MP4 · up to 5 MiB each · 10 files maximum</Text>
                <Pressable disabled={submitting || Boolean(createdRequestId)} onPress={() => void chooseAttachments()} style={styles.inlineState}><MaterialIcons color={colors.primary} name="attach-file" size={20} /><Text style={styles.inlineStateText}>Choose files</Text></Pressable>
                {attachments.map((item) => <View key={item.key} style={styles.inlineState}><MaterialIcons color={colors.primary} name={item.mimeType.startsWith('video/') ? 'videocam' : 'image'} size={20} /><Text numberOfLines={1} style={styles.inlineStateText}>{item.name} · {(item.size / 1024 / 1024).toFixed(1)} MiB{item.status === 'failed' ? ' · Failed' : item.status === 'uploaded' ? ' · Uploaded' : ''}</Text>{!submitting && !createdRequestId ? <Pressable onPress={() => { if (submission.current.edit()) setAttachments((current) => current.filter((entry) => entry.key !== item.key)); }}><Text style={styles.inlineRetry}>Remove</Text></Pressable> : null}</View>)}
                {createdRequestId && attachments.some((item) => item.status !== 'uploaded') ? <Text style={styles.sectionHint}>Request submitted. Uploading attachments…</Text> : null}
              </View>

              </>}
              <FieldError message={errors.submit} />
            </ScrollView>

            <View
              style={[
                styles.footer,
                { paddingBottom: Math.max(insets.bottom, spacing.md) },
              ]}>
              {step === 'review' ? <Pressable accessibilityRole="button" disabled={editLocked} onPress={() => setStep('form')} style={styles.resetButton}><Text style={styles.resetText}>Back to edit</Text></Pressable> : null}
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
                    <Text style={styles.submitButtonText}>{step === 'form' ? 'Continue to Review' : errors.submit ? 'Retry submission' : 'Submit request'}</Text>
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
