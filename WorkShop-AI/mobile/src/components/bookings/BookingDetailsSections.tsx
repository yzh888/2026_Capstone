import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { customerBookingDetailStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { Booking, BookingStatus } from '@/src/types/bookings';
import type { Location, Quote } from '@/src/types/serviceRequests';
import { deviceTimezone } from '@/src/utils/timezone';

const DEVICE_TIMEZONE = deviceTimezone();

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  pending: 'Awaiting provider confirmation',
  confirmed: 'Confirmed',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export function formatBookingMoney(amountMinor: number, currency: string) {
  try {
    const formatter = new Intl.NumberFormat('en-AU', {
      style: 'currency',
      currency,
    });
    const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(amountMinor / 10 ** fractionDigits);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(2)}`;
  }
}

export function formatBookingDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  return date.toLocaleString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatBookingLocation(location: Location | null) {
  if (!location) return 'Location unavailable';
  return [location.address, location.district, location.city].filter(Boolean).join(', ');
}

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
        <Text style={styles.infoLabel}>{label}</Text>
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
  return (
    <View style={styles.summaryCard}>
      <View style={styles.summaryTopRow}>
        <Text style={styles.eyebrow}>SERVICE BOOKING</Text>
        <View style={[styles.statusBadge, statusTone(booking.status)]}>
          <Text style={styles.statusText}>{BOOKING_STATUS_LABELS[booking.status]}</Text>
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
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Booking information</Text>
      <View style={styles.card}>
        <InfoRow
          icon="payments"
          label="Agreed amount"
          value={`${formatBookingMoney(booking.agreedPriceMinor, booking.currency)} (${booking.currency})`}
        />
        <InfoRow
          icon="event"
          label={`Start · ${DEVICE_TIMEZONE}`}
          value={formatBookingDateTime(booking.startsAt)}
        />
        <InfoRow
          icon="event-available"
          label={`End · ${DEVICE_TIMEZONE}`}
          value={formatBookingDateTime(booking.endsAt)}
        />
        <InfoRow
          icon="location-on"
          label="Location"
          value={formatBookingLocation(location)}
        />
        <InfoRow
          icon="description"
          label="Request ref"
          value={`#${booking.serviceRequestId.slice(0, 8).toUpperCase()}`}
        />
        <InfoRow
          icon="confirmation-number"
          label="Booking ref"
          value={`#${booking.id.slice(0, 8).toUpperCase()}`}
        />
        {quote ? (
          <View style={styles.quoteNote}>
            <Text style={styles.infoLabel}>Quote description</Text>
            <Text style={styles.quoteText}>
              {quote.message || 'No additional description.'}
            </Text>
          </View>
        ) : null}
        {children}
      </View>
    </View>
  );
}
