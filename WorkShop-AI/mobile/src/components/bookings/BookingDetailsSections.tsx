import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { formatLocale } from '@/src/i18n';
import { customerBookingDetailStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { Booking, BookingStatus } from '@/src/types/bookings';
import type { Location, Quote } from '@/src/types/serviceRequests';
import {
  bookingStatusLabel,
  formatBookingDateTime,
  formatBookingLocation,
  formatBookingMoney,
} from '@/src/utils/bookingLabels';
import { deviceTimezone } from '@/src/utils/timezone';

const DEVICE_TIMEZONE = deviceTimezone();

// Kept here so existing imports from this file keep working.
export { bookingStatusLabel, formatBookingDateTime, formatBookingLocation, formatBookingMoney };

function statusTone(status: BookingStatus) {
  if (status === 'confirmed') return styles.statusConfirmed;
  if (status === 'in_progress') return styles.statusInProgress;
  if (status === 'completed') return styles.statusCompleted;
  if (status === 'cancelled') return styles.statusCancelled;
  return styles.statusPending;
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIcon}>
        <MaterialIcons color={colors.primary} name={icon} size={19} />
      </View>
      <View style={styles.infoCopy}>
        <Text style={styles.infoLabel}>{label.toLocaleUpperCase(formatLocale())}</Text>
        <Text style={styles.infoValue}>{value}</Text>
      </View>
    </View>
  );
}

export function BookingSummaryCard({
  booking,
  title,
  counterpartyName,
}: {
  booking: Booking;
  title: string;
  counterpartyName: string;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.summaryCard}>
      <View style={styles.summaryTopRow}>
        <Text style={styles.eyebrow}>{t('bookings.sections.eyebrow')}</Text>
        <View style={[styles.statusBadge, statusTone(booking.status)]}>
          <Text style={styles.statusText}>{bookingStatusLabel(booking.status)}</Text>
        </View>
      </View>
      <Text style={styles.bookingTitle}>{title}</Text>
      <Text style={styles.providerName}>{counterpartyName}</Text>
    </View>
  );
}

export function BookingInformationSection({
  booking,
  location,
  quote,
  children,
}: {
  booking: Booking;
  location: Location | null;
  quote: Quote | null;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{t('bookings.sections.informationTitle')}</Text>
      <View style={styles.card}>
        <InfoRow
          icon="payments"
          label={t('bookings.facts.agreedAmount')}
          value={`${formatBookingMoney(booking.agreedPriceMinor, booking.currency)} (${booking.currency})`}
        />
        <InfoRow
          icon="event"
          label={t('bookings.facts.start', { timeZone: DEVICE_TIMEZONE })}
          value={formatBookingDateTime(booking.startsAt)}
        />
        <InfoRow
          icon="event-available"
          label={t('bookings.facts.end', { timeZone: DEVICE_TIMEZONE })}
          value={formatBookingDateTime(booking.endsAt)}
        />
        <InfoRow
          icon="location-on"
          label={t('bookings.sections.location')}
          value={formatBookingLocation(location)}
        />
        <InfoRow
          icon="description"
          label={t('bookings.facts.requestRef')}
          value={`#${booking.serviceRequestId.slice(0, 8).toUpperCase()}`}
        />
        <InfoRow
          icon="confirmation-number"
          label={t('bookings.facts.bookingRef')}
          value={`#${booking.id.slice(0, 8).toUpperCase()}`}
        />
        {quote ? (
          <View style={styles.quoteNote}>
            <Text style={styles.infoLabel}>{t('bookings.sections.quoteDescription').toLocaleUpperCase(formatLocale())}</Text>
            <Text style={styles.quoteText}>
              {quote.message || t('bookings.detail.noDescription')}
            </Text>
          </View>
        ) : null}
        {children}
      </View>
    </View>
  );
}
