import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import type { AiConversation, PricingResponse } from '../../types/aiV3';
import { formatLocale } from '../../i18n';
import { formatMinorCurrencyExact } from '../../utils/aiCurrency';
import { formatDateTime, formatNumber } from '../../utils/format';
import { styles } from './styles';

type PricingContext = {
  categories: { id: string; label: string }[];
  geography: { city: string | null; district: string | null } | null;
  comparison: { currency: { code: string; fraction_digits: number }; basis: { price_kind: string; quantity: string; unit: string };
    scope: { label: string; inclusions: Record<string, string> } } | null;
};

export function canSelectPricingPackage(conversation: AiConversation | null | undefined, response: PricingResponse) {
  if (!conversation || response.scope_choice?.status !== 'required') return false;
  const state = conversation.task_state, current = state.metadata.location_authority;
  const categories = (response.pricing.context as PricingContext).categories;
  return current?.status === 'active' && response.metadata.location_authority.status === 'active'
    && current.revision === response.metadata.location_authority.revision && response.task_revision === conversation.state_revision
    && state.metadata.field_status.location_ref === 'user_confirmed'
    && Boolean(state.location_ref && state.metadata.location?.ref === state.location_ref)
    && categories.length === state.category_ids.length && categories.every(category => state.category_ids.includes(category.id));
}

export function PricingAnalysisView({ response, active, disabled, historical, onPackage }: {
  response: PricingResponse; active: boolean; disabled: boolean; historical: boolean; onPackage?: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [, refresh] = useState(0);
  const p = response.pricing, analytics = response.analytics, quotation = response.quotation;
  const comparison = quotation?.comparison ?? quotation;
  const context = p.context as PricingContext;
  const freshness = p.freshness as { oldest_price_verified_at: string | null; newest_price_verified_at: string | null };
  const count = p.accounting as { independent_provider_count: number | null };
  const currency = context.comparison?.currency;
  const text = (key: string, fallback: string) => t(key as never, { defaultValue: fallback }) as string;
  const value = (code: string) => text(`assistant.pricing.values.${code}`, code.replaceAll('_', ' '));
  const money = (minor: string) => {
    if (!currency) return t('assistant.pricing.minorUnits', { amount: minor });
    return formatMinorCurrencyExact(minor, currency.code, formatLocale(), currency.fraction_digits);
  };
  const date = (value: string | null) => value ? formatDateTime(value, { timeZone: 'UTC', timeZoneName: 'short' }) || value : t('assistant.pricing.unavailable');
  const stale = Date.parse(p.expires_at) <= Date.now();
  useEffect(() => {
    const expiry = Date.parse(p.expires_at);
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return;
    const timer = setTimeout(() => refresh(value => value + 1), Math.min(2147483647, expiry - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [p.expires_at]);
  return <View accessibilityLabel={t('assistant.pricing.referenceLabel')} style={styles.stack}>
    <Text style={styles.heading}>{p.limitations.some(item => item.code === 'SYNTHETIC_DEMONSTRATION_ONLY') ? t('assistant.pricing.syntheticReference') : t('assistant.pricing.listedReference')}</Text>
    {historical ? <Text style={styles.muted}>{t('assistant.pricing.historicalResult')}</Text> : null}
    <Text selectable style={styles.text}>{response.message}</Text>
    <Text style={styles.text}>{p.outcome === 'ok' ? t('assistant.pricing.balanced') : t('assistant.pricing.noReference')}</Text>
    {stale ? <Text accessibilityRole="alert" style={styles.notice}>{t('assistant.pricing.expired')}</Text> : null}
    {context.comparison ? <View style={styles.card}>
      <Text style={styles.heading}>{t('assistant.pricing.package')}</Text>
      <Text style={styles.text}>{context.comparison.scope.label}; {context.comparison.basis.quantity} {value(context.comparison.basis.unit)}; {value(context.comparison.basis.price_kind)}; {context.comparison.currency.code}</Text>
      <Text style={styles.heading}>{t('assistant.pricing.inclusions')}</Text>
      <Text style={styles.text}>{Object.entries(context.comparison.scope.inclusions).map(([key, item]) => `${value(key)}: ${value(item)}`).join('; ')}</Text>
      <Text style={styles.heading}>{t('assistant.pricing.categoryLocation')}</Text>
      <Text style={styles.text}>{context.categories.map(category => category.label).join(', ')} — {[context.geography?.city, context.geography?.district].filter(Boolean).join(', ')}</Text>
      <Text style={styles.heading}>{t('assistant.pricing.contributions')}</Text>
      <Text style={styles.text}>{count.independent_provider_count == null ? t('assistant.pricing.unavailable') : formatNumber(count.independent_provider_count)}</Text>
    </View> : null}
    {response.source ? <Text style={styles.text}>{t('assistant.pricing.sourceSummary', { sources: response.source.admitted_classes.map(value).join(', '), version: response.source.catalogue_version })}</Text> : null}
    {response.provider_price?.status === 'available' ? <Text style={styles.text}>{t('assistant.pricing.providerPrice', { amount: money(response.provider_price.amount_minor), source: value(response.provider_price.source_class), date: date(response.provider_price.confirmed_at) })}</Text> : null}
    {response.provider_price?.status === 'unavailable' ? <Text style={styles.text}>{t('assistant.pricing.providerUnavailable')}</Text> : null}
    <Text style={styles.text}>{t('assistant.pricing.confirmationDates', { oldest: date(freshness.oldest_price_verified_at), newest: date(freshness.newest_price_verified_at) })}</Text>
    {comparison?.status === 'compared' ? <Text style={styles.text}>{quotation?.message}</Text> : null}
    {comparison?.status === 'cannot_compare' ? <Text style={styles.text}>{t('assistant.pricing.cannotCompare', { reason: value(comparison.reason ?? '').toLocaleLowerCase(i18n.language) })}</Text> : null}
    {response.scope_choice?.status === 'required' ? <View style={styles.card}>
      <Text style={styles.heading}>{t('assistant.pricing.choosePackage')}</Text>
      <Text style={styles.text}>{response.scope_choice.options.length ? response.scope_choice.question : t('assistant.pricing.noPackage')}</Text>
      <View style={styles.row}>{response.scope_choice.options.map(option => { const blocked = !active || disabled || !onPackage; return <Pressable accessibilityRole="button" accessibilityState={{ disabled: blocked }} key={option.id} disabled={blocked} onPress={() => onPackage?.(option.id)} style={[styles.button, blocked && styles.disabled]}><Text style={styles.buttonText}>{option.label}</Text></Pressable>; })}</View>
    </View> : null}
    {analytics ? <>
      <View accessibilityLabel={t('assistant.pricing.historyLabel')} style={styles.card}>
        <Text style={styles.heading}>{t('assistant.pricing.historyTitle')}</Text>
        {analytics.history.status === 'observed_changes' ? <><Text style={styles.text}>{t('assistant.pricing.historyNotice')}</Text>{analytics.history.periods.map(period => <Text key={period.start} style={styles.text}>• {t('assistant.pricing.historyPeriod', { start: date(period.start), end: date(period.end), amount: money(period.median_minor), count: period.provider_count })}</Text>)}</> : <Text style={styles.text}>{t('assistant.pricing.noHistory')}</Text>}
        <Text style={styles.text}>{analytics.time.message === 'Observed confirmation periods do not establish weekend, night, emergency or seasonal surcharges.' ? t('assistant.pricing.noSurcharges') : analytics.time.message} {t('assistant.pricing.periodTimezone', { timezone: analytics.time.timezone })}</Text>
      </View>
      <View accessibilityLabel={t('assistant.pricing.demandLabel')} style={styles.card}>
        <Text style={styles.heading}>{t('assistant.pricing.demandTitle')}</Text><Text style={styles.text}>{t('assistant.pricing.demandNotice')}</Text>
        {analytics.demand.status === 'observed' ? <><Text style={styles.text}>{t('assistant.pricing.observedDays', { count: analytics.demand.buckets.length })}</Text>{analytics.demand.buckets.map(bucket => <Text key={bucket.start} style={styles.text}>• {t('assistant.pricing.demandPeriod', { start: date(bucket.start), end: date(bucket.end), count: bucket.count })}</Text>)}</> : <Text style={styles.text}>{t('assistant.pricing.noDemand', { reason: value(analytics.demand.status) })}</Text>}
        {analytics.forecast.status === 'forecast' ? <Text style={styles.text}>{t('assistant.pricing.forecast', { start: analytics.forecast.start ? date(analytics.forecast.start) : undefined, count: analytics.forecast.predicted_count })}</Text> : <Text style={styles.text}>{t('assistant.pricing.noForecast', { reason: value(analytics.forecast.status) })}</Text>}
      </View>
    </> : null}
    <View style={styles.stack}>{p.limitations.map(limit => <Text key={limit.code} style={styles.muted}>• {i18n.exists(`assistant.pricing.limitations.${limit.code}`) ? text(`assistant.pricing.limitations.${limit.code}`, limit.message) : limit.message}</Text>)}</View>
    <Text style={styles.muted}>{t('assistant.pricing.computed', { date: date(p.computed_at) })}</Text>
  </View>;
}
