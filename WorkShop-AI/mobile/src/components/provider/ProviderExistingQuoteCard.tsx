import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';

import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { failureMessage } from '@/src/components/provider/providerLabels';
import {
  formatDateTime,
  formatMoney,
  RequestInfoRow,
} from '@/src/components/requests/RequestDetailsSections';
import i18n from '@/src/i18n';
import { customerRequestDetailStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { Quote } from '@/src/types/serviceRequests';
import { userMessageText, type UserMessage } from '@/src/utils/errors';
import { deviceTimezone } from '@/src/utils/timezone';

const DEVICE_TIMEZONE = deviceTimezone();

interface ProviderExistingQuoteCardProps {
  onWithdrawn(quote: Quote): Promise<void> | void;
  quote: Quote;
}

export function ProviderExistingQuoteCard({
  onWithdrawn,
  quote,
}: ProviderExistingQuoteCardProps) {
  const { t } = useTranslation();
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<UserMessage | null>(null);

  const withdraw = async () => {
    if (withdrawing || quote.status !== 'pending') return;
    setWithdrawing(true);
    setWithdrawError(null);
    try {
      const response = await serviceRequestsApi.withdrawQuote(quote.id);
      await onWithdrawn(response.quote);
    } catch (error) {
      setWithdrawError(failureMessage(error, 'providerWorkspace.quote.withdrawFailed'));
      setWithdrawing(false);
    }
  };

  const confirmWithdraw = () => {
    if (withdrawing || quote.status !== 'pending') return;
    Alert.alert(
      i18n.t('providerWorkspace.quote.withdrawTitle'),
      i18n.t('providerWorkspace.quote.withdrawWarning'),
      [
        { text: i18n.t('requests.providerDetail.cancel'), style: 'cancel' },
        {
          text: i18n.t('requests.providerDetail.withdrawQuote'),
          style: 'destructive',
          onPress: () => void withdraw(),
        },
      ],
    );
  };

  const accepted = quote.status === 'accepted';

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{t('requests.providerDetail.yourQuote')}</Text>
      <View style={[styles.quoteCard, accepted && styles.acceptedQuote]}>
        <View style={styles.quoteHeader}>
          <View style={styles.quoteProviderCopy}>
            <Text style={styles.cardTitle}>{t('requests.providerDetail.quoteDetails')}</Text>
          </View>
          <View
            style={[
              styles.quoteStatus,
              accepted && styles.quoteStatusAccepted,
            ]}>
            <Text
              style={[
                styles.quoteStatusText,
                accepted && styles.quoteStatusTextAccepted,
              ]}>
              {t(`requests.quoteStatus.${quote.status}`, { defaultValue: quote.status })}
            </Text>
          </View>
        </View>

        <Text style={styles.quotePrice}>
          {formatMoney(quote.amountMinor, quote.currency)}
        </Text>
        <Text style={styles.quoteMessage}>
          {quote.message || t('requests.shared.noDescription')}
        </Text>
        <View style={styles.divider} />

        <RequestInfoRow
          icon="event"
          label={t('providerWorkspace.quote.withTimezone', {
            label: t('requests.shared.proposedStart'),
            timezone: DEVICE_TIMEZONE,
          })}
          value={formatDateTime(quote.proposedStartAt)}
        />
        <RequestInfoRow
          icon="event-available"
          label={t('providerWorkspace.quote.withTimezone', {
            label: t('requests.shared.proposedEnd'),
            timezone: DEVICE_TIMEZONE,
          })}
          value={formatDateTime(quote.proposedEndAt)}
        />
        <RequestInfoRow
          icon="hourglass-bottom"
          label={t('providerWorkspace.quote.withTimezone', {
            label: t('requests.providerDetail.expires'),
            timezone: DEVICE_TIMEZONE,
          })}
          value={formatDateTime(quote.expiresAt)}
        />

        {withdrawError ? (
          <Text style={styles.errorBanner}>{userMessageText(withdrawError)}</Text>
        ) : null}

        {quote.status === 'pending' ? (
          <Pressable
            accessibilityRole="button"
            disabled={withdrawing}
            onPress={confirmWithdraw}
            style={({ pressed }) => [
              styles.closeButton,
              (pressed || withdrawing) && styles.buttonPressed,
            ]}>
            {withdrawing ? <ActivityIndicator color={colors.error} /> : null}
            <Text style={styles.closeButtonText}>
              {withdrawing
                ? t('requests.providerDetail.withdrawing')
                : t('requests.providerDetail.withdrawQuote')}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
