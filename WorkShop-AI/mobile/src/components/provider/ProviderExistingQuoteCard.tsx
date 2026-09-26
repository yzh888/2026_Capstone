import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';

import { ApiError } from '@/src/api/client';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import {
  formatDateTime,
  formatMoney,
  RequestInfoRow,
} from '@/src/components/requests/RequestDetailsSections';
import { customerRequestDetailStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { Quote } from '@/src/types/serviceRequests';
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
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState('');

  const withdraw = async () => {
    if (withdrawing || quote.status !== 'pending') return;
    setWithdrawing(true);
    setWithdrawError('');
    try {
      const response = await serviceRequestsApi.withdrawQuote(quote.id);
      await onWithdrawn(response.quote);
    } catch (error) {
      setWithdrawError(
        error instanceof ApiError ? error.message : 'Unable to withdraw this quote.',
      );
      setWithdrawing(false);
    }
  };

  const confirmWithdraw = () => {
    if (withdrawing || quote.status !== 'pending') return;
    Alert.alert(
      'Withdraw this quote?',
      'This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Withdraw Quote',
          style: 'destructive',
          onPress: () => void withdraw(),
        },
      ],
    );
  };

  const accepted = quote.status === 'accepted';

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Your quote</Text>
      <View style={[styles.quoteCard, accepted && styles.acceptedQuote]}>
        <View style={styles.quoteHeader}>
          <View style={styles.quoteProviderCopy}>
            <Text style={styles.cardTitle}>Quote details</Text>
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
              {quote.status}
            </Text>
          </View>
        </View>

        <Text style={styles.quotePrice}>
          {formatMoney(quote.amountMinor, quote.currency)}
        </Text>
        <Text style={styles.quoteMessage}>
          {quote.message || 'No description provided.'}
        </Text>
        <View style={styles.divider} />

        <RequestInfoRow
          icon="event"
          label={`Proposed start · ${DEVICE_TIMEZONE}`}
          value={formatDateTime(quote.proposedStartAt)}
        />
        <RequestInfoRow
          icon="event-available"
          label={`Proposed end · ${DEVICE_TIMEZONE}`}
          value={formatDateTime(quote.proposedEndAt)}
        />
        <RequestInfoRow
          icon="hourglass-bottom"
          label={`Expires · ${DEVICE_TIMEZONE}`}
          value={formatDateTime(quote.expiresAt)}
        />

        {withdrawError ? <Text style={styles.errorBanner}>{withdrawError}</Text> : null}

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
              {withdrawing ? 'Withdrawing…' : 'Withdraw Quote'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
