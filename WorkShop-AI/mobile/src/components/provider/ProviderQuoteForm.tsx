import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ApiError } from '@/src/api/client';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { formatDateTime } from '@/src/components/requests/RequestDetailsSections';
import {
  createRequestSheetStyles as formStyles,
  customerRequestDetailStyles as detailStyles,
} from '@/src/styles';
import { colors } from '@/src/theme';
import type { ServiceRequest } from '@/src/types/serviceRequests';
import { deviceTimezone } from '@/src/utils/timezone';

interface ProviderQuoteFormProps {
  request: ServiceRequest;
  onSubmitted(): Promise<void> | void;
}

interface QuoteDraft {
  amount: string;
  message: string;
  expiresAt: Date | null;
  proposedStartAt: Date | null;
  proposedEndAt: Date | null;
}

type QuoteDateField = 'expiresAt' | 'proposedStartAt' | 'proposedEndAt';
type QuoteErrors = Partial<Record<keyof QuoteDraft, string>>;

interface OpenPicker {
  field: QuoteDateField;
  mode: 'date' | 'time' | 'datetime';
  value: Date;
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
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match || (match[2]?.length ?? 0) > fractionDigits) return null;

  const scale = 10 ** fractionDigits;
  const whole = Number(match[1]);
  const fractional = Number((match[2] ?? '').padEnd(fractionDigits, '0') || '0');
  const result = whole * scale + fractional;
  return Number.isSafeInteger(result) ? result : null;
}

function FieldError({ message }: { message?: string }) {
  return message ? <Text style={formStyles.fieldError}>{message}</Text> : null;
}

export function ProviderQuoteForm({ request, onSubmitted }: ProviderQuoteFormProps) {
  const currentDeviceTimezone = deviceTimezone();
  const [draft, setDraft] = useState<QuoteDraft>({
    amount: '',
    message: '',
    expiresAt: null,
    proposedStartAt: null,
    proposedEndAt: null,
  });
  const [errors, setErrors] = useState<QuoteErrors>({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [picker, setPicker] = useState<OpenPicker | null>(null);

  const update = <Key extends keyof QuoteDraft>(key: Key, value: QuoteDraft[Key]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setSubmitError('');
  };

  const openPicker = (field: QuoteDateField) => {
    const value = draft[field] ?? new Date();
    setPicker({
      field,
      mode: Platform.OS === 'ios' ? 'datetime' : 'date',
      value,
    });
  };

  const handlePickerChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (!picker) return;
    if (event.type === 'dismissed' || !selected) {
      setPicker(null);
      return;
    }

    if (Platform.OS === 'android' && picker.mode === 'date') {
      const next = new Date(selected);
      next.setHours(
        picker.value.getHours(),
        picker.value.getMinutes(),
        0,
        0,
      );
      setPicker({ field: picker.field, mode: 'time', value: next });
      return;
    }

    const next = new Date(picker.value);
    if (picker.mode === 'time') {
      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
    } else {
      next.setTime(selected.getTime());
    }
    update(picker.field, next);
    setPicker(Platform.OS === 'ios' ? { ...picker, value: next } : null);
  };

  const validate = () => {
    const nextErrors: QuoteErrors = {};
    const fractionDigits = currencyFractionDigits(request.currency);
    const amountMinor = majorToMinorUnits(draft.amount, fractionDigits);

    if (amountMinor == null || amountMinor <= 0) {
      nextErrors.amount = `Enter a positive amount with up to ${fractionDigits} decimal places.`;
    }
    if (draft.message.trim().length > 3000) {
      nextErrors.message = 'Quote description must be 3,000 characters or fewer.';
    }
    if (draft.expiresAt && draft.expiresAt <= new Date()) {
      nextErrors.expiresAt = 'Quote expiry must be in the future.';
    }

    const hasStart = Boolean(draft.proposedStartAt);
    const hasEnd = Boolean(draft.proposedEndAt);
    if (hasStart !== hasEnd) {
      const message = 'Enter both alternative start and end times, or leave both blank.';
      if (!hasStart) nextErrors.proposedStartAt = message;
      if (!hasEnd) nextErrors.proposedEndAt = message;
    } else if (
      draft.proposedStartAt &&
      draft.proposedEndAt &&
      draft.proposedEndAt <= draft.proposedStartAt
    ) {
      nextErrors.proposedEndAt = 'Alternative end time must be later than the start time.';
    }

    setErrors(nextErrors);
    return { amountMinor, valid: Object.keys(nextErrors).length === 0 };
  };

  const submit = async () => {
    if (submitting) return;
    const result = validate();
    if (!result.valid || result.amountMinor == null) return;

    setSubmitting(true);
    setSubmitError('');
    try {
      await serviceRequestsApi.createQuote(request.id, {
        amountMinor: result.amountMinor,
        currency: request.currency,
        message: draft.message.trim() || null,
        expiresAt: draft.expiresAt?.toISOString() ?? null,
        proposedStartAt: draft.proposedStartAt?.toISOString() ?? null,
        proposedEndAt: draft.proposedEndAt?.toISOString() ?? null,
      });
      await onSubmitted();
    } catch (error) {
      setSubmitError(
        error instanceof ApiError ? error.message : 'Unable to send this quote.',
      );
      setSubmitting(false);
    }
  };

  const DateField = ({ field, label }: { field: QuoteDateField; label: string }) => (
    <View style={formStyles.section}>
      <Text style={formStyles.fieldLabel}>{label}</Text>
      <Pressable
        accessibilityLabel={`Choose ${label.toLowerCase()}`}
        accessibilityRole="button"
        disabled={submitting}
        onPress={() => openPicker(field)}
        style={[formStyles.input, errors[field] && formStyles.inputError]}>
        <Text style={formStyles.choiceChipText}>
          {draft[field] ? formatDateTime(draft[field]!.toISOString()) : 'Optional'}
        </Text>
      </Pressable>
      {draft[field] ? (
        <Pressable
          accessibilityRole="button"
          disabled={submitting}
          onPress={() => update(field, null)}
          style={formStyles.resetButton}>
          <Text style={formStyles.resetText}>Clear</Text>
        </Pressable>
      ) : null}
      <FieldError message={errors[field]} />
    </View>
  );

  return (
    <View style={detailStyles.section}>
      <Text style={detailStyles.sectionTitle}>Send a quote</Text>
      <View style={detailStyles.card}>
        <Text style={detailStyles.cardCopy}>
          Set your price and optionally suggest a different service time.
        </Text>
        <Text style={detailStyles.cardCopy}>
          Date and time fields use your device time zone: {currentDeviceTimezone}.
        </Text>

        <View>
          <Text style={formStyles.fieldLabel}>Quote price ({request.currency})</Text>
          <TextInput
            accessibilityLabel={`Quote price in ${request.currency}`}
            editable={!submitting}
            keyboardType="decimal-pad"
            onChangeText={(value) => update('amount', value)}
            placeholder="0"
            placeholderTextColor={colors.muted}
            style={[formStyles.input, errors.amount && formStyles.inputError]}
            value={draft.amount}
          />
          <FieldError message={errors.amount} />
        </View>

        <View>
          <Text style={formStyles.fieldLabel}>Quote description · Optional</Text>
          <TextInput
            accessibilityLabel="Quote description"
            editable={!submitting}
            maxLength={3000}
            multiline
            onChangeText={(value) => update('message', value)}
            placeholder="Explain the work included, pricing, and any additional notes."
            placeholderTextColor={colors.muted}
            style={[
              formStyles.input,
              formStyles.multilineInput,
              errors.message && formStyles.inputError,
            ]}
            textAlignVertical="top"
            value={draft.message}
          />
          <Text style={formStyles.characterCount}>{draft.message.length} / 3,000</Text>
          <FieldError message={errors.message} />
        </View>

        <DateField field="expiresAt" label="Quote expiry" />

        <View>
          <Text style={detailStyles.cardTitle}>Suggest another time · Optional</Text>
          <Text style={detailStyles.cardCopy}>
            Both fields are required when proposing an alternative time.
          </Text>
          <DateField field="proposedStartAt" label="Alternative start" />
          <DateField field="proposedEndAt" label="Alternative end" />
        </View>

        {picker ? (
          <>
            <DateTimePicker
              display={picker.mode === 'date' ? 'calendar' : 'spinner'}
              is24Hour
              minimumDate={picker.field === 'expiresAt' ? new Date() : undefined}
              mode={picker.mode}
              onChange={handlePickerChange}
              value={picker.value}
            />
            {Platform.OS === 'ios' ? (
              <Pressable onPress={() => setPicker(null)} style={formStyles.resetButton}>
                <Text style={formStyles.resetText}>Done</Text>
              </Pressable>
            ) : null}
          </>
        ) : null}

        {submitError ? <Text style={detailStyles.errorBanner}>{submitError}</Text> : null}

        <Pressable
          accessibilityRole="button"
          disabled={submitting}
          onPress={() => void submit()}
          style={({ pressed }) => [
            formStyles.submitButton,
            submitting && formStyles.submitButtonDisabled,
            pressed && !submitting && formStyles.submitButtonPressed,
          ]}>
          {submitting ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <Text style={formStyles.submitButtonText}>Send Quote</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}
