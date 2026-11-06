import { router } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import type { AiRecommendation, PublicResponse } from '../../types/aiV3';
import { clarificationQuestionKeys, replyMessages } from '../../api/aiV3Protocol';
import { formatMinorCurrencyExact } from '../../utils/aiCurrency';
import { formatDateTime } from '../../utils/format';
import { caveatText, categoryText, fieldText, oneDecimal, optionText, questionText, rationaleText, replyText } from './responseText';
import { styles } from './styles';
import { PricingAnalysisView } from './PricingAnalysisView';
import { colors } from '../../theme';

const OBJECTIVE_QUESTION = 'Should I keep the current service objective and add details, or would you like to confirm a replacement in Search?';

export function Action({ children, onPress, disabled = false }: { children: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.button, disabled && styles.disabled]}><Text style={styles.buttonText}>{children}</Text></Pressable>;
}
function Recommendation({ card: r, conversationId }: { card: AiRecommendation; conversationId?: string }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const rating = r.rating.count === 0 ? t('assistant.card.noRatings')
    : r.rating.average === null ? t('assistant.card.ratingUnavailable')
      : t('assistant.card.ratingValue', { average: oneDecimal(r.rating.average), ratings: r.rating.count });
  const lead = r.rationales.find(reason => reason.relation === 'supports_need' || reason.relation === 'possible_fit') ?? r.rationales[0];
  const leadText = lead ? rationaleText(lead, r) : null;
  const otherReasons = r.rationales.filter(reason => reason !== lead);
  const availability = r.availability && (r.availability.status === 'unknown' ? t('assistant.card.availabilityUnknown')
    : r.availability.status === 'no_overlap' ? t('assistant.card.availabilityNoOverlap')
      : t('assistant.card.availabilityOverlap', { minutes: r.availability.free_overlap_minutes }));
  return <View accessibilityLabel={`${t('assistant.card.option', { rank: r.rank })}: ${r.business_name}, ${r.service.title}`} style={styles.card}>
    <View style={styles.recommendationHeader}>
      <View style={styles.recommendationIdentity}><Text style={styles.heading}>{r.business_name}</Text><Text style={styles.text}>{r.service.title}</Text></View>
      <View style={styles.recommendationPrice}><Text style={styles.priceText}>{formatMinorCurrencyExact(r.service.reference_price.minor, r.service.reference_price.currency)}</Text><Text style={styles.priceCaption}>{t('assistant.card.referencePrice')}</Text></View>
    </View>
    <View style={styles.recommendationMeta}>
      <Text style={[styles.verificationPill, r.verification_status === 'verified' && styles.verificationPillVerified]}>{r.verification_status === 'verified' ? '✓ ' : ''}{t(`assistant.card.verificationStatus.${r.verification_status}`, { defaultValue: r.verification_status })}</Text>
      <Text style={styles.ratingText}>★ {rating}</Text>
    </View>
    {!expanded && leadText ? <Text numberOfLines={1} style={styles.recommendationLead}>{leadText}</Text> : null}
    <View style={styles.recommendationActions}>
      <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/(tabs)/provider-service', params: { providerId: r.provider_id, serviceId: r.service_id, fromAssistant: '1', ...(conversationId ? { assistantConversationId: conversationId } : {}) } })} style={styles.recommendationPrimary}><Text style={styles.recommendationPrimaryText}>{t('assistant.card.viewDetails')}</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={styles.recommendationToggle}>
        <Text style={styles.recommendationToggleText}>{t(expanded ? 'assistant.card.hideDetails' : 'assistant.card.moreDetails')}</Text>
        <MaterialIcons color={colors.text} name={expanded ? 'expand-less' : 'expand-more'} size={20} />
      </Pressable>
    </View>
    {expanded ? <View style={styles.recommendationDetail}>
      <View style={styles.recommendationFacts}>
        <View style={styles.recommendationFact}><Text style={styles.factLabel}>{t('assistant.card.category')}</Text><Text style={styles.text}>{categoryText(r.service.category.name, r.service.category.slug)}</Text></View>
        <View style={styles.recommendationFact}><Text style={styles.factLabel}>{t('assistant.card.experience')}</Text><Text style={styles.text}>{t('assistant.card.experienceYears', { years: r.experience_years })}</Text></View>
        <View style={styles.recommendationFact}><Text style={styles.factLabel}>{t('assistant.card.coverage')}</Text><Text style={styles.text}>{[r.coverage.district, r.coverage.city, r.coverage.country_code].filter(Boolean).join(', ')}</Text></View>
        <View style={styles.recommendationFact}><Text style={styles.factLabel}>{t('assistant.card.distance')}</Text><Text style={styles.text}>{t('assistant.card.distanceValue', { distance: oneDecimal(r.coverage.distance_km) })}</Text></View>
      </View>
      {leadText ? <View style={styles.recommendationExplanation}><Text style={styles.detailHeading}>{t('assistant.card.reasons')}</Text><Text style={styles.text}>{leadText}</Text></View> : null}
      <View style={styles.evidenceSection}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: evidenceOpen }} onPress={() => setEvidenceOpen(value => !value)} style={styles.evidenceToggle}>
          <Text style={styles.evidenceToggleText}>{t('assistant.card.evidenceAndLimits')}</Text><MaterialIcons color={colors.primary} name={evidenceOpen ? 'expand-less' : 'expand-more'} size={20} />
        </Pressable>
        {evidenceOpen ? <View style={styles.evidenceBody}>
          {otherReasons.map((reason, index) => <Text key={index} style={styles.muted}>• {t(`assistant.card.relation.${reason.relation}`)}: {rationaleText(reason, r)}</Text>)}
          {availability ? <Text style={styles.muted}>• {t('assistant.card.schedule')}: {t('assistant.card.noSlotReserved', { status: availability })}</Text> : null}
          {r.caveats.map((caveat, index) => <Text key={index} style={styles.muted}>• {caveatText(caveat)}</Text>)}
          <Text style={styles.muted}>{t('assistant.evidence.observed')} {formatDateTime(r.observed_at)}</Text>
          <Text style={styles.muted}>{t('assistant.evidence.expiry')} {formatDateTime(r.expires_at)}</Text>
        </View> : null}
      </View>
    </View> : null}
  </View>;
}
export function AiReply({ response, active, disabled, historical = false, answer, onPackage, conversationId }: { response: PublicResponse; active: boolean; disabled: boolean; historical?: boolean; answer: (text: string) => void; onPackage?: (id: string) => void; conversationId?: string }) {
  const { t } = useTranslation();
  const [resultsOpen, setResultsOpen] = useState(false);
  if (response.status === 'pricing_analysis') return <PricingAnalysisView response={response} active={active} disabled={disabled} historical={historical} onPackage={onPackage} />;
  if (response.status === 'recommendations') {
    const detailCaveats = response.caveats.filter(caveat => caveat.code !== 'reference_price_only' && caveat.code !== 'quote_required');
    const hasIncompleteCaveat = response.caveats.some(caveat => caveat.code === 'incomplete_candidate_set');
    return <View style={styles.stack}>
      <Text accessibilityRole="header" style={styles.resultTitle}>{t('assistant.matches.title')}</Text>
      {response.recommendations.map(card => <Recommendation key={`${card.provider_id}:${card.service_id}`} card={card} conversationId={conversationId} />)}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: resultsOpen }} onPress={() => setResultsOpen(value => !value)} style={styles.disclosureButton}>
        <Text style={styles.buttonText}>{t('assistant.matches.aboutResults')}</Text>
        <MaterialIcons color={colors.primary} name={resultsOpen ? 'expand-less' : 'expand-more'} size={20} />
      </Pressable>
      {resultsOpen ? <View style={styles.resultDetails}>
        <Text style={styles.muted}><Text style={styles.resultDetailLabel}>{t('assistant.matches.priceLabel')} </Text>{t('assistant.matches.priceInfo')}</Text>
        <Text style={styles.muted}><Text style={styles.resultDetailLabel}>{t('assistant.matches.listingLabel')} </Text>{t('assistant.matches.listingInfo')}</Text>
        {detailCaveats.map((caveat, index) => <Text key={`${caveat.code}:${index}`} style={styles.muted}>• {caveatText(caveat)}</Text>)}
        {!response.coverage.search_complete && !hasIncompleteCaveat ? <Text style={styles.muted}>{t('assistant.matches.coveragePartial')}</Text> : null}
      </View> : null}
      {active ? <Action onPress={() => router.push('/(tabs)/search')}>{t('assistant.matches.browseMore')}</Action> : null}
    </View>;
  }
  const clarification = response.status === 'clarification' ? response.clarification : null;
  const knownClarification = Boolean(clarification && (clarificationQuestionKeys[clarification.question] || clarification.question === OBJECTIVE_QUESTION));
  const message = replyText(response);
  const showMessage = !clarification || (response.message !== replyMessages.clarification && message !== questionText(clarification.question));
  const showFieldHint = Boolean(clarification && !knownClarification && clarification.missing_fields.length);
  const showManualSearch = active && ['no_match', 'unavailable', 'out_of_scope'].includes(response.status);
  return <View style={styles.stack}>
    {showMessage ? <Text selectable style={styles.text}>{message}</Text> : null}
    {clarification ? <View style={styles.questionCard}>
      <Text style={styles.questionLabel}>{t('assistant.conversation.quickQuestion')}</Text>
      <Text style={styles.heading}>{questionText(clarification.question)}</Text>
      {showFieldHint ? <Text style={styles.muted}>{t('assistant.conversation.detailsToConfirm', { fields: clarification.missing_fields.map(fieldText).join(', ') })}</Text> : null}
      {active ? <View style={styles.row}>{clarification.options.map(option => <Action key={option} onPress={() => answer(option)} disabled={disabled}>{optionText(option)}</Action>)}</View> : null}
    </View> : null}
    {'caveats' in response && response.caveats.map((caveat, index) => <Text key={index} style={styles.muted}>{caveatText(caveat)}</Text>)}
    {'coverage' in response && <Text style={styles.muted}>{t('assistant.conversation.coverage')} {response.coverage.search_complete ? t('assistant.conversation.coverageComplete') : t('assistant.conversation.coverageIncomplete')}</Text>}
    {response.status === 'no_match' && <Text style={styles.text}>{t('assistant.conversation.noMatchHint')}</Text>}
    {showManualSearch ? <Action onPress={() => router.push('/(tabs)/search')}>{t('assistant.conversation.browse')}</Action> : null}
  </View>;
}
