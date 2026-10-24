import i18n from '../i18n';
import { formatMoney } from './format';

// Labels shown for stored API values. The raw value is the fallback, so an unknown
// status never shows a translation key. The value sent to the API never changes.

export function requestStatusLabel(status: string) {
  return i18n.t(`requests.requestStatus.${status}`, { defaultValue: status });
}

export function quoteStatusLabel(status: string) {
  return i18n.t(`requests.quoteStatus.${status}`, { defaultValue: status });
}

export function referenceStatusLabel(status: string) {
  return i18n.t(`requests.referenceStatus.${status}`, { defaultValue: status });
}

export function providerResponseStatusLabel(status: string) {
  return i18n.t(`requests.providerResponseStatus.${status}`, { defaultValue: status });
}

export function urgencyLabel(urgency: string) {
  return i18n.t(`requests.urgency.${urgency}`, { defaultValue: urgency });
}

export function formatBudget(request: {
  budgetMinMinor: number | null;
  budgetMaxMinor: number | null;
  currency: string;
}) {
  const minimum = request.budgetMinMinor;
  const maximum = request.budgetMaxMinor;

  if (minimum == null && maximum == null) return i18n.t('requests.shared.notSpecified');
  if (minimum != null && maximum != null) {
    return `${formatMoney(minimum, request.currency)} – ${formatMoney(maximum, request.currency)}`;
  }
  if (minimum != null) {
    return i18n.t('requests.shared.budgetFrom', { amount: formatMoney(minimum, request.currency) });
  }
  return i18n.t('requests.shared.budgetUpTo', { amount: formatMoney(maximum!, request.currency) });
}
