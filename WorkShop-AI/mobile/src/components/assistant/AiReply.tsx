import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import type { AiRecommendation, PublicResponse } from '../../types/aiV3';
import { formatMinorCurrencyExact } from '../../utils/aiCurrency';
import { formatDateTime } from '../../utils/format';
import { caveatText, categoryText, fieldText, oneDecimal, optionText, questionText, rationaleText, replyText } from './responseText';
import { styles } from './styles';

export function Action({ children, onPress, disabled = false }: { children: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.button, disabled && styles.disabled]}><Text style={styles.buttonText}>{children}</Text></Pressable>;
}
function Recommendation({ card: r }: { card: AiRecommendation }) {
  const { t } = useTranslation();
  const rating = r.rating.count === 0 ? t('assistant.card.noRatings')
    : r.rating.average === null ? t('assistant.card.ratingUnavailable')
      : t('assistant.card.ratingValue', { average: oneDecimal(r.rating.average), ratings: r.rating.count });
  return <View style={styles.card}>
    <Text style={styles.muted}>{t('assistant.card.option', { rank: r.rank })} · {categoryText(r.service.category.name, r.service.category.slug)}</Text>
    <Text style={styles.heading}>{r.service.title}</Text><Text style={styles.text}>{r.business_name}</Text>
    <Text style={styles.text}>{t('assistant.mobile.referencePrice', { price: formatMinorCurrencyExact(r.service.reference_price.minor, r.service.reference_price.currency) })}</Text>
    <Text style={styles.text}>{rating}</Text>
    <Text style={styles.text}>{t('assistant.mobile.verificationLine', { status: t(`assistant.card.verificationStatus.${r.verification_status}`, { defaultValue: r.verification_status }), years: r.experience_years })}</Text>
    <Text style={styles.text}>{t('assistant.mobile.coverageLine', { place: [r.coverage.district, r.coverage.city, r.coverage.country_code].filter(Boolean).join(', '), distance: oneDecimal(r.coverage.distance_km) })}</Text>
    {r.availability && <Text style={styles.muted}>{t('assistant.mobile.availabilityLine', {
      status: t(`assistant.mobile.availabilityStatus.${r.availability.status}`, { defaultValue: r.availability.status }),
      minutes: r.availability.free_overlap_minutes,
      starts: r.availability.starts_at, ends: r.availability.ends_at, timezone: r.availability.timezone,
    })}</Text>}
    {r.rationales.map((reason, index) => <Text key={index} style={styles.text}>{t('assistant.mobile.rationaleLine', { relation: t(`assistant.card.relation.${reason.relation}`), text: rationaleText(reason, r) })}</Text>)}
    {r.caveats.map((caveat, index) => <Text key={index} style={styles.muted}>{caveatText(caveat)}</Text>)}
    <Text style={styles.muted}>{t('assistant.mobile.observedLine', { observed: formatDateTime(r.observed_at), expires: formatDateTime(r.expires_at) })}</Text>
    <Action onPress={() => router.push({ pathname: '/(tabs)/provider-service', params: { providerId: r.provider_id, serviceId: r.service_id } })}>{t('assistant.mobile.viewServiceDetails')}</Action>
  </View>;
}
export function AiReply({ response, active, disabled, answer }: { response: PublicResponse; active: boolean; disabled: boolean; answer: (text: string) => void }) {
  const { t } = useTranslation();
  return <View style={styles.stack}>
    <Text selectable style={styles.text}>{replyText(response)}</Text>
    {response.clarification && <><Text style={styles.heading}>{questionText(response.clarification.question)}</Text><Text style={styles.muted}>{t('assistant.conversation.detailsToConfirm', { fields: response.clarification.missing_fields.map(fieldText).join(', ') })}</Text>{active && <View style={styles.row}>{response.clarification.options.map(option => <Action key={option} onPress={() => answer(option)} disabled={disabled}>{optionText(option)}</Action>)}</View>}</>}
    {'recommendations' in response && response.recommendations.map(card => <Recommendation key={`${card.provider_id}:${card.service_id}`} card={card} />)}
    {'caveats' in response && response.caveats.map((caveat, index) => <Text key={index} style={styles.muted}>{caveatText(caveat)}</Text>)}
    {'coverage' in response && <Text style={styles.muted}>{t('assistant.conversation.coverage')} {response.coverage.search_complete ? t('assistant.conversation.coverageComplete') : t('assistant.conversation.coverageIncomplete')}</Text>}
    {response.status === 'no_match' && <Text style={styles.text}>{t('assistant.conversation.noMatchHint')}</Text>}
  </View>;
}
