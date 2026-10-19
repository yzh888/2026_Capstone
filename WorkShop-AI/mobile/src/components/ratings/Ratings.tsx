import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ratingsApi } from '@/src/api/ratings';
import { PrimaryButton } from '@/src/components/Buttons';
import { useBookingReview, useRatingResource } from '@/src/hooks/useRatings';
import { dimensions, statusLabel } from '@/src/types/ratings';
import { colors, radius, spacing } from '@/src/theme';
function Retry({ error, onPress }: { error: string; onPress(): void }) {
  return <View><Text accessibilityRole="alert" style={styles.error}>{error}</Text><PrimaryButton label="Retry" onPress={onPress} /></View>;
}
export function BookingReviewForm({ bookingId, providerId, verificationStatus }: { bookingId: string; providerId: string; verificationStatus?: string }) {
  const state = useBookingReview(bookingId);
  return <View style={styles.card}>
    <Text style={styles.title}>{state.review ? 'Your review' : 'Review service'}</Text>
    {state.loading && <ActivityIndicator accessibilityLabel="Checking review" color={colors.primary} />}
    {state.error ? <Text accessibilityRole="alert" style={styles.error}>{state.error}</Text> : null}
    {!state.loading && !state.ready && !state.review && <PrimaryButton label="Retry review check" onPress={state.retry} />}
    {state.review ? <>
      <Text accessibilityLiveRegion="polite" style={styles.text}>{state.submitted ? 'Review submitted successfully.' : 'This booking has already been reviewed.'}</Text>
      {dimensions.map(([key, label]) => <Text style={styles.text} key={key}>{label}: {state.review![key]} / 5</Text>)}
      {state.review.reviewText ? <Text style={styles.text}>{state.review.reviewText}</Text> : null}
      {state.submitted && <ProviderRatings providerId={providerId} verificationStatus={verificationStatus} />}
    </> : state.ready && <>
      {dimensions.map(([key, label]) => <View key={key} style={styles.dimension}>
        <Text style={styles.text}>{label}</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.stars}>
          {[1, 2, 3, 4, 5].map(value => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={`${label}: ${value} of 5`} accessibilityState={{ checked: state.ratings[key] === value, disabled: state.busy }} disabled={state.busy} onPress={() => state.setRatings(current => ({ ...current, [key]: value }))} style={[styles.star, value <= state.ratings[key] && styles.selected]}>
            <Text style={styles.starText}>★</Text>
          </Pressable>)}
        </View>
      </View>)}
      <Text style={styles.text}>Review (optional)</Text>
      <TextInput accessibilityLabel="Review (optional)" multiline maxLength={5000} editable={!state.busy} value={state.text} onChangeText={state.setText} style={styles.input} />
      <PrimaryButton label="Submit review" loading={state.busy} onPress={() => void state.submit()} />
    </>}
  </View>;
}
function RatingSummaryCard({ providerId }: { providerId: string }) {
  const resource = useRatingResource(ratingsApi.summary, providerId);
  const summary = resource.data?.ratingSummary;
  return <View style={styles.card}><Text style={styles.title}>Rating summary</Text>
    {resource.error ? <Retry error={resource.error} onPress={resource.retry} /> : !summary ? <ActivityIndicator accessibilityLabel="Loading ratings" color={colors.primary} /> : <>
      <Text style={styles.text}>{summary.reviewCount} reviews</Text>
      {!summary.reviewCount && <Text style={styles.text}>No reviews yet.</Text>}
      {dimensions.map(([, label, key]) => <Text key={key} style={styles.text}>{label}: {summary.averages[key]?.toFixed(2) ?? '—'} / 5</Text>)}
      {[5, 4, 3, 2, 1].map(star => <View key={star} style={styles.distribution} accessibilityLabel={`${star} star reviews: ${summary.distribution[star] ?? 0}`}>
        <Text style={styles.text}>{star} ★</Text>
        <View style={styles.track}><View style={[styles.fill, { width: `${summary.reviewCount ? Math.min(100, (summary.distribution[star] ?? 0) / summary.reviewCount * 100) : 0}%` }]} /></View>
        <Text style={styles.text}>{summary.distribution[star] ?? 0}</Text>
      </View>)}
    </>}
  </View>;
}
export function TrustScoreCard({ providerId, verificationStatus }: { providerId: string; verificationStatus?: string | null }) {
  const trust = useRatingResource(ratingsApi.trust, providerId);
  const summary = useRatingResource(ratingsApi.summary, providerId);
  return <View style={styles.card}><Text style={styles.title}>Trust Score</Text>
    {trust.error ? <Retry error={trust.error} onPress={trust.retry} /> : !trust.data ? <ActivityIndicator accessibilityLabel="Loading Trust Score" color={colors.primary} /> : <>
      <Text style={styles.score}>{trust.data.trustScore?.score ?? '—'} / 100</Text>
      <Text style={styles.text}>Data sufficiency: {statusLabel(trust.data.trustScore?.status)}</Text>
    </>}
    {summary.error ? <Retry error="Rating and review count unavailable." onPress={summary.retry} /> : !summary.data ? <ActivityIndicator accessibilityLabel="Loading review count" color={colors.primary} /> : <>
      <Text style={styles.text}>Rating: {summary.data.ratingSummary.averages.overall?.toFixed(2) ?? '—'} / 5</Text>
      <Text style={styles.text}>Review Count: {summary.data.ratingSummary.reviewCount}</Text>
    </>}
    <Text style={styles.text}>Verification: {statusLabel(verificationStatus)}</Text>
  </View>;
}
export function ProviderRatings(props: { providerId: string; verificationStatus?: string | null }) {
  return <View style={styles.group}><RatingSummaryCard providerId={props.providerId} /><TrustScoreCard {...props} /></View>;
}
const styles = StyleSheet.create({
  group: { gap: spacing.md },
  card: { backgroundColor: colors.surface, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, gap: spacing.sm },
  title: { color: colors.text, fontSize: 20, fontWeight: '700' },
  text: { color: colors.text, fontSize: 15, flexShrink: 1 },
  score: { color: colors.primary, fontSize: 30, fontWeight: '700' },
  error: { color: colors.error },
  dimension: { gap: spacing.xs },
  stars: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  star: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm },
  selected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  starText: { color: colors.primary, fontSize: 24 },
  input: { color: colors.text, minHeight: 100, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: spacing.sm, textAlignVertical: 'top' },
  distribution: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  track: { flex: 1, height: 8, backgroundColor: colors.border, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: 8, backgroundColor: colors.primary },
});
