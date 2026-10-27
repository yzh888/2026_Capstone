import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';

import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { failureMessage } from '@/src/components/provider/providerLabels';
import {
  QUOTE_MESSAGE_LIMIT,
  validateQuoteDraft,
  type QuoteDraft,
  type QuoteErrors,
  type QuoteFieldError,
} from '@/src/components/provider/quoteValidation';
import { formatLocale } from '@/src/i18n';
import {
  createRequestSheetStyles as formStyles,
  customerRequestDetailStyles as detailStyles,
} from '@/src/styles';
import { colors } from '@/src/theme';
import type { ServiceRequest } from '@/src/types/serviceRequests';
import { userMessageText, type UserMessage } from '@/src/utils/errors';
import { formatDateTime, formatNumber } from '@/src/utils/format';
import { deviceTimezone } from '@/src/utils/timezone';

interface ProviderQuoteFormProps {
  request: ServiceRequest;
  onSubmitted(): Promise<void> | void;
}

type QuoteDateField = 'expiresAt' | 'proposedStartAt' | 'proposedEndAt';

interface OpenPicker {
  field: QuoteDateField;
  mode: 'date' | 'time' | 'datetime';
  value: Date;
}

function FieldError({ error }: { error?: QuoteFieldError }) {
  const { t } = useTranslation();
  return error ? <Text style={formStyles.fieldError}>{t(error.key, error.values)}</Text> : null;
}

export function ProviderQuoteForm({ request, onSubmitted }: ProviderQuoteFormProps) {
  const { t } = useTranslation();
  const currentDeviceTimezone = deviceTimezone();
  const [draft, setDraft] = useState<QuoteDraft>({
    amount: '',
    message: '',
    expiresAt: null,
    proposedStartAt: null,
    proposedEndAt: null,
  });
  const [errors, setErrors] = useState<QuoteErrors>({});
  const [submitError, setSubmitError] = useState<UserMessage | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [picker, setPicker] = useState<OpenPicker | null>(null);

  const update = <Key extends keyof QuoteDraft>(key: Key, value: QuoteDraft[Key]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setSubmitError(null);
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
    const result = validateQuoteDraft(draft, request.currency);
    setErrors(result.errors);
    return result;
  };

  const submit = async () => {
    if (submitting) return;
    const result = validate();
    if (!result.valid || result.amountMinor == null) return;

    setSubmitting(true);
    setSubmitError(null);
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
      setSubmitError(failureMessage(error, 'providerWorkspace.quote.sendFailed'));
      setSubmitting(false);
    }
  };

  const DateField = ({ field, label }: { field: QuoteDateField; label: string }) => (
    <View style={formStyles.section}>
      <Text style={formStyles.fieldLabel}>{label}</Text>
      <Pressable
        accessibilityLabel={t('providerWorkspace.quote.chooseDate', { field: label })}
        accessibilityRole="button"
        disabled={submitting}
        onPress={() => openPicker(field)}
        style={[formStyles.input, errors[field] && formStyles.inputError]}>
        <Text style={formStyles.choiceChipText}>
          {draft[field] ? formatDateTime(draft[field]!) : t('requests.quoteForm.optional')}
        </Text>
      </Pressable>
      {draft[field] ? (
        <Pressable
          accessibilityRole="button"
          disabled={submitting}
          onPress={() => update(field, null)}
          style={formStyles.resetButton}>
          <Text style={formStyles.resetText}>{t('providerWorkspace.quote.clear')}</Text>
        </Pressable>
      ) : null}
      <FieldError error={errors[field]} />
    </View>
  );

  return (
    <View style={detailStyles.section}>
      <Text style={detailStyles.sectionTitle}>{t('requests.quoteForm.title')}</Text>
      <View style={detailStyles.card}>
        <Text style={detailStyles.cardCopy}>{t('requests.quoteForm.subtitle')}</Text>
        <Text style={detailStyles.cardCopy}>
          {t('providerWorkspace.quote.deviceTimezone', { timezone: currentDeviceTimezone })}
        </Text>

        <View>
          <Text style={formStyles.fieldLabel}>
            {t('requests.quoteForm.price', { currency: request.currency })}
          </Text>
          <TextInput
            accessibilityLabel={t('providerWorkspace.quote.priceLabel', { currency: request.currency })}
            editable={!submitting}
            keyboardType="decimal-pad"
            onChangeText={(value) => update('amount', value)}
            placeholder="0"
            placeholderTextColor={colors.muted}
            style={[formStyles.input, errors.amount && formStyles.inputError]}
            value={draft.amount}
          />
          <FieldError error={errors.amount} />
        </View>

        <View>
          <Text style={formStyles.fieldLabel}>
            {t('providerWorkspace.quote.optionalField', { field: t('requests.quoteForm.description') })}
          </Text>
          <TextInput
            accessibilityLabel={t('requests.quoteForm.description')}
            editable={!submitting}
            maxLength={QUOTE_MESSAGE_LIMIT}
            multiline
            onChangeText={(value) => update('message', value)}
            placeholder={t('requests.quoteForm.descriptionPlaceholder')}
            placeholderTextColor={colors.muted}
            style={[
              formStyles.input,
              formStyles.multilineInput,
              errors.message && formStyles.inputError,
            ]}
            textAlignVertical="top"
            value={draft.message}
          />
          <Text style={formStyles.characterCount}>
            {t('providerWorkspace.quote.characterCount', {
              length: formatNumber(draft.message.length),
              limit: formatNumber(QUOTE_MESSAGE_LIMIT),
            })}
          </Text>
          <FieldError error={errors.message} />
        </View>

        <DateField field="expiresAt" label={t('requests.quoteForm.expiry')} />

        <View>
          <Text style={detailStyles.cardTitle}>
            {t('providerWorkspace.quote.optionalField', { field: t('requests.quoteForm.suggestTime') })}
          </Text>
          <Text style={detailStyles.cardCopy}>{t('requests.quoteForm.suggestTimeHelp')}</Text>
          <DateField field="proposedStartAt" label={t('requests.quoteForm.alternativeStart')} />
          <DateField field="proposedEndAt" label={t('requests.quoteForm.alternativeEnd')} />
        </View>

        {picker ? (
          <>
            {/* iOS shows the picker in this locale; Android always follows the device language. */}
            <DateTimePicker
              display={picker.mode === 'date' ? 'calendar' : 'spinner'}
              is24Hour
              locale={formatLocale()}
              minimumDate={picker.field === 'expiresAt' ? new Date() : undefined}
              mode={picker.mode}
              onChange={handlePickerChange}
              value={picker.value}
            />
            {Platform.OS === 'ios' ? (
              <Pressable onPress={() => setPicker(null)} style={formStyles.resetButton}>
                <Text style={formStyles.resetText}>{t('providerWorkspace.quote.done')}</Text>
              </Pressable>
            ) : null}
          </>
        ) : null}

        {submitError ? (
          <Text style={detailStyles.errorBanner}>{userMessageText(submitError)}</Text>
        ) : null}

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
            <Text style={formStyles.submitButtonText}>{t('requests.quoteForm.send')}</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}
