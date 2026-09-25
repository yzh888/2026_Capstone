import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Text, View } from 'react-native';

import {
  customerRequestDetailStyles as styles,
  customerRequestsStyles as requestListStyles,
} from '@/src/styles';
import { colors } from '@/src/theme';
import type {
  Location,
  ServiceRequest,
  ServiceRequestStatus,
} from '@/src/types/serviceRequests';
import { deviceTimezone } from '@/src/utils/timezone';

const DEVICE_TIMEZONE = deviceTimezone();

export function formatMoney(amountMinor: number, currency: string) {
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

function formatBudget(request: ServiceRequest) {
  const minimum = request.budgetMinMinor;
  const maximum = request.budgetMaxMinor;

  if (minimum == null && maximum == null) return 'Not specified';
  if (minimum != null && maximum != null) {
    return `${formatMoney(minimum, request.currency)} – ${formatMoney(maximum, request.currency)}`;
  }
  if (minimum != null) return `From ${formatMoney(minimum, request.currency)}`;
  return `Up to ${formatMoney(maximum!, request.currency)}`;
}

export function formatDateTime(value: string | null) {
  if (!value) return 'Not specified';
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

export function formatSchedule(startValue: string | null, endValue: string | null) {
  if (!startValue) return 'Flexible';
  const start = new Date(startValue);
  if (Number.isNaN(start.getTime())) return 'Unavailable';

  const date = start.toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const startTime = start.toLocaleTimeString('en-AU', {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (!endValue) return `${date}, ${startTime}`;

  const end = new Date(endValue);
  if (Number.isNaN(end.getTime())) return `${date}, ${startTime}`;
  const endTime = end.toLocaleTimeString('en-AU', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${date}, ${startTime}–${endTime}`;
}

export function formatLocation(location: Location | null) {
  if (!location) return 'Location unavailable';
  return [location.address, location.district, location.city].filter(Boolean).join(', ');
}

function statusTone(status: ServiceRequestStatus) {
  if (status === 'booked') return requestListStyles.statusBooked;
  if (status === 'cancelled' || status === 'closed') return requestListStyles.statusClosed;
  if (status === 'quoted') return requestListStyles.statusQuoted;
  if (status === 'matched') return requestListStyles.statusMatched;
  if (status === 'draft') return requestListStyles.statusDraft;
  return requestListStyles.statusOpen;
}

export function RequestInfoRow({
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

export function RequestSummaryCard({
  categoryName,
  request,
}: {
  categoryName?: string;
  request: ServiceRequest;
}) {
  return (
    <View style={styles.summaryCard}>
      <View style={styles.summaryTopRow}>
        <Text style={styles.eyebrow}>{categoryName ?? 'SERVICE REQUEST'}</Text>
        <View style={[requestListStyles.statusBadge, statusTone(request.status)]}>
          <Text style={requestListStyles.statusText}>{request.status}</Text>
        </View>
      </View>
      <Text style={styles.requestTitle}>{request.rawQuery}</Text>
      <Text style={styles.submittedAt}>
        Submitted {formatDateTime(request.createdAt)}
      </Text>
    </View>
  );
}

export function RequestOverviewSection({
  categoryName,
  request,
}: {
  categoryName?: string;
  request: ServiceRequest;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Request overview</Text>
      <View style={styles.card}>
        <Text style={styles.descriptionLabel}>Description</Text>
        <Text style={styles.description}>
          {request.description || 'No additional details were provided.'}
        </Text>
        <View style={styles.divider} />
        <RequestInfoRow
          icon="category"
          label="Category"
          value={categoryName ?? 'Not specified'}
        />
        <RequestInfoRow
          icon="priority-high"
          label="Urgency"
          value={request.urgency.charAt(0).toUpperCase() + request.urgency.slice(1)}
        />
        <RequestInfoRow icon="payments" label="Budget" value={formatBudget(request)} />
      </View>
    </View>
  );
}

export function RequestScheduleLocationSection({
  location,
  request,
}: {
  location: Location | null;
  request: ServiceRequest;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Schedule & location</Text>
      <View style={styles.card}>
        <RequestInfoRow
          icon="event"
          label={`Preferred time · ${DEVICE_TIMEZONE}`}
          value={formatSchedule(request.preferredStartAt, request.preferredEndAt)}
        />
        <RequestInfoRow
          icon="location-on"
          label="Service location"
          value={formatLocation(location)}
        />
      </View>
    </View>
  );
}
