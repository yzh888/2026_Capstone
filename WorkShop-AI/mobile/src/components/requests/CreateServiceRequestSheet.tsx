import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState, useMemo } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';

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

interface RequestDraft {
  rawQuery: string;
  description: string;
  locationId: string;
  preferredDate: string;
  preferredStartTime: string;
  preferredEndTime: string;
  urgency: ServiceRequestUrgency;
  budgetMin: string;
  budgetMax: string;
}
type PendingAttachment = { key: string; uri: string; name: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4'; size: number; status: 'pending' | 'failed' | 'uploaded' };

type DraftErrors = Partial<Record<keyof RequestDraft | 'submit', string>>;

const URGENCY_OPTIONS: { label: string; value: ServiceRequestUrgency }[] = [
  { label: 'Low', value: 'low' },
  { label: 'Normal', value: 'normal' },
  { label: 'High', value: 'high' },
  { label: 'Emergency', value: 'emergency' },
];

function initialDraft(service: Service): RequestDraft {
  return {
    rawQuery: service.title,
    description: '',
    locationId: '',
    preferredDate: '',
    preferredStartTime: '',
    preferredEndTime: '',
    urgency: 'normal',
    budgetMin: '',
    budgetMax: '',
  };
}

function localDateValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function localTimeValue(date: Date) {
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${hour}:${minute}`;
}

function datePickerValue(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) return new Date();

  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
}

function timePickerValue(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  const result = new Date();

  if (match) {
    result.setHours(Number(match[1]), Number(match[2]), 0, 0);
  }

  return result;
}

function localDateTimeToIso(date: string, time: string) {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const value = new Date(year, month - 1, day, hour, minute, 0, 0);

  if (
    value.getFullYear() !== year ||
    value.getMonth() !== month - 1 ||
    value.getDate() !== day ||
    value.getHours() !== hour ||
    value.getMinutes() !== minute
  ) {
    return null;
  }

  return value.toISOString();
}

function currencyFractionDigits(currency: string) {
  try {
    return (
      new Intl.NumberFormat('en', { style: 'currency', currency })
        .resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

function majorToMinorUnits(value: string, fractionDigits: number) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match || (match[2]?.length ?? 0) > fractionDigits) return null;

  const scale = 10 ** fractionDigits;
  const whole = Number(match[1]);
  const fractional = Number((match[2] ?? '').padEnd(fractionDigits, '0') || '0');
  const result = whole * scale + fractional;
  return Number.isSafeInteger(result) ? result : null;
}

function createSubmissionId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    const value = character === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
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
  return message ? <Text style={styles.fieldError}>{message}</Text> : null;
}

export function CreateServiceRequestSheet({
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
  const [submissionId, setSubmissionId] = useState(createSubmissionId);
  const [attemptedSubmission, setAttemptedSubmission] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [createdRequestId, setCreatedRequestId] = useState<string | null>(null);

  const [pickerField, setPickerField] = useState<'date' | 'startTime' | 'endTime' | null>(null);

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
    if (!visible) return;
    setDraft(initialDraft(service));
    setErrors({});
    setSubmissionId(createSubmissionId());
    setAttemptedSubmission(false);
    setSubmitting(false);
    setAttachments([]);
    setCreatedRequestId(null);
  }, [service, visible]);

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
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined, submit: undefined }));
    if (attemptedSubmission) {
      setSubmissionId(createSubmissionId());
      setAttemptedSubmission(false);
    }
  };


  const handlePickerChange = (
    event: DateTimePickerEvent,
    value?: Date,
  ) => {
    if (Platform.OS === 'android') {
      setPickerField(null);
    }

    if (event.type === 'dismissed' || !value || !pickerField) {
      return;
    }

    if (pickerField === 'date') {
      updateDraft('preferredDate', localDateValue(value));
      return;
    }

    if (pickerField === 'startTime') {
      updateDraft('preferredStartTime', localTimeValue(value));
      return;
    }

    updateDraft('preferredEndTime', localTimeValue(value));
  };

  const validate = () => {
    const nextErrors: DraftErrors = {};
    const preferredStartAt = localDateTimeToIso(
      draft.preferredDate,
      draft.preferredStartTime,
    );
    const preferredEndAt = localDateTimeToIso(
      draft.preferredDate,
      draft.preferredEndTime,
    );
    const fractionDigits = currencyFractionDigits(service.currency);
    const budgetMinMinor = draft.budgetMin
      ? majorToMinorUnits(draft.budgetMin, fractionDigits)
      : null;
    const budgetMaxMinor = draft.budgetMax
      ? majorToMinorUnits(draft.budgetMax, fractionDigits)
      : null;

    if (!draft.rawQuery.trim()) {
      nextErrors.rawQuery = 'Describe the service you need.';
    } else if (draft.rawQuery.length > 4000) {
      nextErrors.rawQuery = 'Service request must be 4,000 characters or fewer.';
    }

    if (!draft.preferredDate) {
      nextErrors.preferredDate = 'Choose a preferred date.';
    } else if (draft.preferredDate < localDateValue()) {
      nextErrors.preferredDate = 'Preferred date cannot be in the past.';
    }
    if (!draft.preferredStartTime || !preferredStartAt) {
      nextErrors.preferredStartTime = 'Enter a valid start time using HH:MM.';
    }
    if (!draft.preferredEndTime || !preferredEndAt) {
      nextErrors.preferredEndTime = 'Enter a valid end time using HH:MM.';
    }
    if (preferredStartAt && preferredEndAt && preferredEndAt <= preferredStartAt) {
      nextErrors.preferredEndTime = 'End time must be later than start time.';
    }

    if (!draft.locationId || !locationOptions.some((item) => item.id === draft.locationId)) {
      nextErrors.locationId = 'Choose a valid service location.';
    }
    if (draft.description.length > 5000) {
      nextErrors.description = 'Additional details must be 5,000 characters or fewer.';
    }
    if (draft.budgetMin && (budgetMinMinor === null || budgetMinMinor <= 0)) {
      nextErrors.budgetMin = `Use a positive amount with up to ${fractionDigits} decimal places.`;
    }
    if (draft.budgetMax && (budgetMaxMinor === null || budgetMaxMinor <= 0)) {
      nextErrors.budgetMax = `Use a positive amount with up to ${fractionDigits} decimal places.`;
    }
    if (
      budgetMinMinor !== null &&
      budgetMaxMinor !== null &&
      budgetMaxMinor < budgetMinMinor
    ) {
      nextErrors.budgetMax = 'Maximum budget must be at least the minimum budget.';
    }

    setErrors(nextErrors);
    return {
      valid: Object.keys(nextErrors).length === 0,
      preferredStartAt,
      preferredEndAt,
      budgetMinMinor,
      budgetMaxMinor,
    };
  };

  const submit = async () => {
    if (submitting) return;
    const result = validate();
    if (!result.valid || !result.preferredStartAt || !result.preferredEndAt) return;

    setSubmitting(true);
    setAttemptedSubmission(true);
    try {
      const serviceRequest = createdRequestId ? { id: createdRequestId } : (await serviceRequestsApi.create({
        rawQuery: draft.rawQuery.trim(),
        description: draft.description.trim() || null,
        categoryId: service.categoryId,
        locationId: draft.locationId,
        providerId: provider.id,
        serviceId: service.id,
        submissionId,
        budgetMinMinor: result.budgetMinMinor,
        budgetMaxMinor: result.budgetMaxMinor,
        currency: service.currency,
        preferredStartAt: result.preferredStartAt,
        preferredEndAt: result.preferredEndAt,
        urgency: draft.urgency,
        status: 'open',
      })).serviceRequest;
      if (!createdRequestId) setCreatedRequestId(serviceRequest.id);
      for (const item of attachments.filter((entry) => entry.status !== 'uploaded')) {
        setAttachments((current) => current.map((entry) => entry.key === item.key ? { ...entry, status: 'pending' } : entry));
        try { await serviceRequestsApi.uploadAttachment(serviceRequest.id, item); setAttachments((current) => current.map((entry) => entry.key === item.key ? { ...entry, status: 'uploaded' } : entry)); }
        catch { setAttachments((current) => current.map((entry) => entry.key === item.key ? { ...entry, status: 'failed' } : entry)); throw new Error('Some attachments could not be uploaded. Retry to upload only the failed files.'); }
      }
      onCreated(serviceRequest as ServiceRequest);
    } catch (error) {
      setErrors((current) => ({
        ...current,
        submit:
          error instanceof ApiError
            ? error.message
            : 'Unable to create the request. Please try again.',
      }));
    } finally {
      setSubmitting(false);
    }
  };

  const chooseAttachments = async () => {
    if (submitting || createdRequestId) return;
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
                <Text style={styles.title}>Request a quote</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={submitting}
                onPress={() => {
                  setDraft(initialDraft(service));
                  setErrors({});
                  setSubmissionId(createSubmissionId());
                  setAttemptedSubmission(false);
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

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>What service do you need?</Text>
                <Text style={styles.fieldLabel}>Request summary</Text>
                <TextInput
                  maxLength={4000}
                  onChangeText={(value) => updateDraft('rawQuery', value)}
                  placeholder="Describe the job you need completed"
                  placeholderTextColor={colors.muted}
                  style={[styles.input, errors.rawQuery && styles.inputError]}
                  value={draft.rawQuery}
                />
                <FieldError message={errors.rawQuery} />
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Preferred date and time</Text>

                <Text style={styles.fieldLabel}>Date</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setPickerField('date')}
                  style={[
                    styles.input,
                    errors.preferredDate && styles.inputError,
                  ]}>
                  <Text style={styles.choiceChipText}>
                    {draft.preferredDate || 'Choose date'}
                  </Text>
                </Pressable>
                <FieldError message={errors.preferredDate} />

                <View style={styles.twoColumns}>
                  <View style={styles.column}>
                    <Text style={styles.fieldLabel}>Start time</Text>
                    <Pressable
                      accessibilityRole="button"
                      disabled={!draft.preferredDate}
                      onPress={() => setPickerField('startTime')}
                      style={[
                        styles.input,
                        !draft.preferredDate && styles.submitButtonDisabled,
                        errors.preferredStartTime && styles.inputError,
                      ]}>
                      <Text style={styles.choiceChipText}>
                        {draft.preferredStartTime || 'Choose time'}
                      </Text>
                    </Pressable>
                    <FieldError message={errors.preferredStartTime} />
                  </View>

                  <View style={styles.column}>
                    <Text style={styles.fieldLabel}>End time</Text>
                    <Pressable
                      accessibilityRole="button"
                      disabled={!draft.preferredDate}
                      onPress={() => setPickerField('endTime')}
                      style={[
                        styles.input,
                        !draft.preferredDate && styles.submitButtonDisabled,
                        errors.preferredEndTime && styles.inputError,
                      ]}>
                      <Text style={styles.choiceChipText}>
                        {draft.preferredEndTime || 'Choose time'}
                      </Text>
                    </Pressable>
                    <FieldError message={errors.preferredEndTime} />
                  </View>
                </View>

                {pickerField ? (
                  <>
                    <DateTimePicker
                      display={pickerField === 'date' ? 'calendar' : 'spinner'}
                      is24Hour
                      minuteInterval={pickerField === 'date' ? undefined : 5}
                      minimumDate={
                        pickerField === 'date' ? new Date() : undefined
                      }
                      mode={pickerField === 'date' ? 'date' : 'time'}
                      onChange={handlePickerChange}
                      value={
                        pickerField === 'date'
                          ? datePickerValue(draft.preferredDate)
                          : timePickerValue(
                            pickerField === 'startTime'
                              ? draft.preferredStartTime
                              : draft.preferredEndTime,
                          )
                      }
                    />

                    {Platform.OS === 'ios' ? (
                      <Pressable
                        onPress={() => setPickerField(null)}
                        style={styles.resetButton}>
                        <Text style={styles.resetText}>Done</Text>
                      </Pressable>
                    ) : null}
                  </>
                ) : null}
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Service location</Text>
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
                <Text style={styles.sectionTitle}>Urgency</Text>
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
                <Text style={styles.sectionTitle}>Budget</Text>
                <Text style={styles.sectionHint}>Optional · amounts shown in {service.currency}</Text>
                <View style={styles.twoColumns}>
                  <View style={styles.column}>
                    <Text style={styles.fieldLabel}>Minimum</Text>
                    <TextInput
                      keyboardType="decimal-pad"
                      onChangeText={(value) => updateDraft('budgetMin', value)}
                      placeholder="0"
                      placeholderTextColor={colors.muted}
                      style={[styles.input, errors.budgetMin && styles.inputError]}
                      value={draft.budgetMin}
                    />
                    <FieldError message={errors.budgetMin} />
                  </View>
                  <View style={styles.column}>
                    <Text style={styles.fieldLabel}>Maximum</Text>
                    <TextInput
                      keyboardType="decimal-pad"
                      onChangeText={(value) => updateDraft('budgetMax', value)}
                      placeholder="Any"
                      placeholderTextColor={colors.muted}
                      style={[styles.input, errors.budgetMax && styles.inputError]}
                      value={draft.budgetMax}
                    />
                    <FieldError message={errors.budgetMax} />
                  </View>
                </View>
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Additional details</Text>
                <Text style={styles.sectionHint}>Optional</Text>
                <TextInput
                  maxLength={5000}
                  multiline
                  onChangeText={(value) => updateDraft('description', value)}
                  placeholder="Add access details, scope, or anything else the provider should know."
                  placeholderTextColor={colors.muted}
                  style={[
                    styles.input,
                    styles.multilineInput,
                    errors.description && styles.inputError,
                  ]}
                  textAlignVertical="top"
                  value={draft.description}
                />
                <Text style={styles.characterCount}>{draft.description.length} / 5,000</Text>
                <FieldError message={errors.description} />
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Site photos or video</Text><Text style={styles.sectionHint}>Optional · JPEG, PNG, WebP or MP4 · up to 5 MiB each · 10 files maximum</Text>
                <Pressable disabled={submitting || Boolean(createdRequestId)} onPress={() => void chooseAttachments()} style={styles.inlineState}><MaterialIcons color={colors.primary} name="attach-file" size={20} /><Text style={styles.inlineStateText}>Choose files</Text></Pressable>
                {attachments.map((item) => <View key={item.key} style={styles.inlineState}><MaterialIcons color={colors.primary} name={item.mimeType.startsWith('video/') ? 'videocam' : 'image'} size={20} /><Text numberOfLines={1} style={styles.inlineStateText}>{item.name} · {(item.size / 1024 / 1024).toFixed(1)} MiB{item.status === 'failed' ? ' · Failed' : item.status === 'uploaded' ? ' · Uploaded' : ''}</Text>{!submitting && !createdRequestId ? <Pressable onPress={() => setAttachments((current) => current.filter((entry) => entry.key !== item.key))}><Text style={styles.inlineRetry}>Remove</Text></Pressable> : null}</View>)}
                {createdRequestId && attachments.some((item) => item.status !== 'uploaded') ? <Text style={styles.sectionHint}>Request submitted. Uploading attachments…</Text> : null}
              </View>

              <FieldError message={errors.submit} />
            </ScrollView>

            <View
              style={[
                styles.footer,
                { paddingBottom: Math.max(insets.bottom, spacing.md) },
              ]}>
              <Pressable
                accessibilityRole="button"
                disabled={submitting || locationsStatus !== 'ready'}
                onPress={submit}
                style={({ pressed }) => [
                  styles.submitButton,
                  (submitting || locationsStatus !== 'ready') && styles.submitButtonDisabled,
                  pressed && !submitting && styles.submitButtonPressed,
                ]}>
                {submitting ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <>
                    <Text style={styles.submitButtonText}>Submit request</Text>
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
