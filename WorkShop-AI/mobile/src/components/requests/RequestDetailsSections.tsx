import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import i18n, { formatLocale } from '@/src/i18n';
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
import {
  formatDate,
  formatDateTime as formatLocalDateTime,
  formatMoney as formatLocalMoney,
  formatTime,
} from '@/src/utils/format';
import { formatBudget, requestStatusLabel, urgencyLabel } from '@/src/utils/requestLabels';
import { deviceTimezone } from '@/src/utils/timezone';

const DEVICE_TIMEZONE = deviceTimezone();

// Translated labels are already capitalised, so the shared "capitalize" style is not applied to them.
export const requestLabelStyles = StyleSheet.create({
  asWritten: { textTransform: 'none' },
});

// These helpers are called while rendering, so their text follows the current language.
export function formatMoney(amountMinor: number, currency: string) {
  return formatLocalMoney(amountMinor, currency);
}

export function formatDateTime(value: string | null) {
  if (!value) return i18n.t('requests.shared.notSpecified');
  if (Number.isNaN(new Date(value).getTime())) return i18n.t('requests.shared.unavailable');
  return formatLocalDateTime(value);
}

export function formatSchedule(startValue: string | null, endValue: string | null) {
  if (!startValue) return i18n.t('requests.shared.flexible');
  const start = new Date(startValue);
  if (Number.isNaN(start.getTime())) return i18n.t('requests.shared.unavailable');

  const date = formatDate(start);
  const startTime = formatTime(start);
  if (!endValue) return `${date}, ${startTime}`;

  const end = new Date(endValue);
  if (Number.isNaN(end.getTime())) return `${date}, ${startTime}`;
  return `${date}, ${startTime}–${formatTime(end)}`;
}

export function formatLocation(location: Location | null) {
  if (!location) return i18n.t('requests.shared.locationUnavailable');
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
        <Text style={styles.infoLabel}>{label.toLocaleUpperCase(formatLocale())}</Text>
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
  const { t } = useTranslation();
  return (
    <View style={styles.summaryCard}>
      <View style={styles.summaryTopRow}>
        <Text style={styles.eyebrow}>
          {categoryName ?? t('requests.shared.serviceRequest').toLocaleUpperCase(formatLocale())}
        </Text>
        <View style={[requestListStyles.statusBadge, statusTone(request.status)]}>
          <Text style={[requestListStyles.statusText, requestLabelStyles.asWritten]}>
            {requestStatusLabel(request.status)}
          </Text>
        </View>
      </View>
      <Text style={styles.requestTitle}>{request.rawQuery}</Text>
      <Text style={styles.submittedAt}>
        {t('requests.customerDetail.submitted', { date: formatDateTime(request.createdAt) })}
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
  const { t } = useTranslation();
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{t('requests.shared.requestOverview')}</Text>
      <View style={styles.card}>
        <Text style={styles.descriptionLabel}>{t('requests.shared.description').toLocaleUpperCase(formatLocale())}</Text>
        <Text style={styles.description}>
          {request.description || t('requests.customerDetail.noAdditionalDetails')}
        </Text>
        <View style={styles.divider} />
        <RequestInfoRow
          icon="category"
          label={t('requests.shared.category')}
          value={categoryName ?? t('requests.shared.notSpecified')}
        />
        <RequestInfoRow
          icon="priority-high"
          label={t('requests.shared.urgency')}
          value={urgencyLabel(request.urgency)}
        />
        <RequestInfoRow icon="payments" label={t('requests.shared.budget')} value={formatBudget(request)} />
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
  const { t } = useTranslation();
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{t('requests.shared.scheduleLocation')}</Text>
      <View style={styles.card}>
        <RequestInfoRow
          icon="event"
          label={t('requests.shared.preferredTimeZone', { timeZone: DEVICE_TIMEZONE })}
          value={formatSchedule(request.preferredStartAt, request.preferredEndAt)}
        />
        <RequestInfoRow
          icon="location-on"
          label={t('requests.shared.serviceLocation')}
          value={formatLocation(location)}
        />
      </View>
    </View>
  );
}
