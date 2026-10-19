import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import type { AiRecommendation, PublicResponse } from '../../types/aiV3';
import { formatMinorCurrencyExact } from '../../utils/aiCurrency';
import { styles } from './styles';

export function Action({ children, onPress, disabled = false }: { children: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.button, disabled && styles.disabled]}><Text style={styles.buttonText}>{children}</Text></Pressable>;
}
function Recommendation({ card: r }: { card: AiRecommendation }) {
  return <View style={styles.card}>
    <Text style={styles.muted}>Option {r.rank} · {r.service.category.name}</Text>
    <Text style={styles.heading}>{r.service.title}</Text><Text style={styles.text}>{r.business_name}</Text>
    <Text style={styles.text}>Reference price: {formatMinorCurrencyExact(r.service.reference_price.minor, r.service.reference_price.currency, 'en-AU')} — request a quote</Text>
    <Text style={styles.text}>{r.rating.count === 0 ? 'No ratings yet' : r.rating.average === null ? 'Rating unavailable' : `${r.rating.average.toFixed(1)} / 5 (${r.rating.count} ratings)`}</Text>
    <Text style={styles.text}>Verification: {r.verification_status} · {r.experience_years} years experience</Text>
    <Text style={styles.text}>{[r.coverage.district, r.coverage.city, r.coverage.country_code].filter(Boolean).join(', ')} · {r.coverage.distance_km.toFixed(1)} km to service-area centre</Text>
    {r.availability && <Text style={styles.muted}>Schedule observation: {r.availability.status.replaceAll('_', ' ')}; {r.availability.free_overlap_minutes} minutes free published overlap. {r.availability.starts_at} – {r.availability.ends_at} ({r.availability.timezone}). No slot is reserved.</Text>}
    {r.rationales.map((reason, index) => <Text key={index} style={styles.text}>{reason.relation.replaceAll('_', ' ')}: {reason.text}</Text>)}
    {r.caveats.map((caveat, index) => <Text key={index} style={styles.muted}>{caveat.message}</Text>)}
    <Text style={styles.muted}>Listing observed {new Date(r.observed_at).toLocaleString()}; expires {new Date(r.expires_at).toLocaleString()}.</Text>
    <Action onPress={() => router.push({ pathname: '/(tabs)/provider-service', params: { providerId: r.provider_id, serviceId: r.service_id } })}>View service details</Action>
  </View>;
}
export function AiReply({ response, active, disabled, answer }: { response: PublicResponse; active: boolean; disabled: boolean; answer: (text: string) => void }) {
  return <View style={styles.stack}>
    <Text selectable style={styles.text}>{response.message}</Text>
    {response.clarification && <><Text style={styles.heading}>{response.clarification.question}</Text><Text style={styles.muted}>Details to confirm: {response.clarification.missing_fields.map(field => field.replaceAll('_', ' ')).join(', ')}</Text>{active && <View style={styles.row}>{response.clarification.options.map(option => <Action key={option} onPress={() => answer(option)} disabled={disabled}>{option}</Action>)}</View>}</>}
    {'recommendations' in response && response.recommendations.map(card => <Recommendation key={`${card.provider_id}:${card.service_id}`} card={card} />)}
    {'caveats' in response && response.caveats.map((caveat, index) => <Text key={index} style={styles.muted}>{caveat.message}</Text>)}
    {'coverage' in response && <Text style={styles.muted}>Results cover an eligible database subset. {response.coverage.search_complete ? 'This search completed.' : 'Candidate coverage is incomplete.'}</Text>}
    {response.status === 'no_match' && <Text style={styles.text}>Adjust your service requirements or location, or browse services manually.</Text>}
  </View>;
}
