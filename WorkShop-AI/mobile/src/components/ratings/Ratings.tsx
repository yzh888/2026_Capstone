import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ratingsApi } from '@/src/api/ratings';
import { PrimaryButton } from '@/src/components/Buttons';
import { useBookingReview, useRatingResource } from '@/src/hooks/useRatings';
import { dimensions } from '@/src/types/ratings';
import { colors, radius, spacing } from '@/src/theme';
import { userMessageText } from '@/src/utils/errors';
import { ratingDimensionLabel, ratingStatusLabel, formatAverage, formatCount } from '@/src/utils/ratingsText';
function Retry({ error, label, onPress }: { error: string; label: string; onPress(): void }) {
  return <View><Text accessibilityRole="alert" style={styles.error}>{error}</Text><PrimaryButton label={label} onPress={onPress} /></View>;
}
export function BookingReviewForm({ bookingId, providerId, verificationStatus }: { bookingId: string; providerId: string; verificationStatus?: string }) {
  const { t } = useTranslation();
  const state = useBookingReview(bookingId);
  return <View style={styles.card}>
    <Text style={styles.title}>{state.review ? t('ratings.review.yourReview') : t('ratings.review.title')}</Text>
    {state.loading && <ActivityIndicator accessibilityLabel={t('ratings.review.checking')} color={colors.primary} />}
    {state.error ? <Text accessibilityRole="alert" style={styles.error}>{userMessageText(state.error)}</Text> : null}
    {!state.loading && !state.ready && !state.review && <PrimaryButton label={t('ratings.review.retryCheck')} onPress={state.retry} />}
    {state.review ? <>
      <Text accessibilityLiveRegion="polite" style={styles.text}>{state.submitted ? t('ratings.review.submitted') : t('ratings.review.alreadyReviewed')}</Text>
      {dimensions.map(([key, , dimension]) => <Text style={styles.text} key={key}>{t('ratings.review.score', { label: ratingDimensionLabel(dimension), value: formatCount(state.review![key]) })}</Text>)}
      {state.review.reviewText ? <Text style={styles.text}>{state.review.reviewText}</Text> : null}
      {state.submitted && <ProviderRatings providerId={providerId} verificationStatus={verificationStatus} />}
    </> : state.ready && <>
      {dimensions.map(([key, , dimension]) => {
        const label = ratingDimensionLabel(dimension);
        return <View key={key} style={styles.dimension}>
          <Text style={styles.text}>{label}</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.stars}>
            {[1, 2, 3, 4, 5].map(value => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={`${label}: ${t('ratings.review.starOption', { value: formatCount(value) })}`} accessibilityState={{ checked: state.ratings[key] === value, disabled: state.busy }} disabled={state.busy} onPress={() => state.setRatings(current => ({ ...current, [key]: value }))} style={[styles.star, value <= state.ratings[key] && styles.selected]}>
              <Text style={styles.starText}>★</Text>
            </Pressable>)}
          </View>
        </View>;
      })}
      <Text style={styles.text}>{t('ratings.review.textLabel')}</Text>
      <TextInput accessibilityLabel={t('ratings.review.textLabel')} multiline maxLength={5000} editable={!state.busy} value={state.text} onChangeText={state.setText} style={styles.input} />
      <PrimaryButton label={t('ratings.review.submit')} loading={state.busy} onPress={() => void state.submit()} />
    </>}
  </View>;
}
function RatingSummaryCard({ providerId }: { providerId: string }) {
  const { t } = useTranslation();
  const resource = useRatingResource(ratingsApi.summary, providerId);
  const summary = resource.data?.ratingSummary;
  return <View style={styles.card}><Text style={styles.title}>{t('ratings.summary.title')}</Text>
    {resource.error ? <Retry error={userMessageText(resource.error)} label={t('ratings.summary.retry')} onPress={resource.retry} /> : !summary ? <ActivityIndicator accessibilityLabel={t('ratings.summary.loading')} color={colors.primary} /> : <>
      <Text style={styles.text}>{t('ratings.summary.reviewCount', { count: summary.reviewCount })}</Text>
      {!summary.reviewCount && <Text style={styles.text}>{t('ratings.summary.noReviews')}</Text>}
      {dimensions.map(([, , key]) => <Text key={key} style={styles.text}>{t('ratings.review.score', { label: ratingDimensionLabel(key), value: formatAverage(summary.averages[key]) })}</Text>)}
      {[5, 4, 3, 2, 1].map(star => <View key={star} style={styles.distribution} accessibilityLabel={`${t('ratings.summary.starReviews', { star })}: ${formatCount(summary.distribution[star] ?? 0)}`}>
        <Text style={styles.text}>{star} ★</Text>
        <View style={styles.track}><View style={[styles.fill, { width: `${summary.reviewCount ? Math.min(100, (summary.distribution[star] ?? 0) / summary.reviewCount * 100) : 0}%` }]} /></View>
        <Text style={styles.text}>{formatCount(summary.distribution[star] ?? 0)}</Text>
      </View>)}
    </>}
  </View>;
}
export function TrustScoreCard({ providerId, verificationStatus }: { providerId: string; verificationStatus?: string | null }) {
  const { t } = useTranslation();
  const trust = useRatingResource(ratingsApi.trust, providerId);
  const summary = useRatingResource(ratingsApi.summary, providerId);
  const score = trust.data?.trustScore?.score;
  return <View style={styles.card}><Text style={styles.title}>{t('ratings.trust.title')}</Text>
    {trust.error ? <Retry error={userMessageText(trust.error)} label={t('ratings.trust.retry')} onPress={trust.retry} /> : !trust.data ? <ActivityIndicator accessibilityLabel={t('ratings.trust.loading')} color={colors.primary} /> : <>
      <Text style={styles.score}>{score == null ? '—' : formatCount(score)} {t('ratings.trust.outOf')}</Text>
      <Text style={styles.text}>{t('ratings.trust.dataSufficiency', { status: ratingStatusLabel(trust.data.trustScore?.status) })}</Text>
    </>}
    {summary.error ? <Retry error={t('ratings.trust.countUnavailable')} label={t('ratings.trust.retryCount')} onPress={summary.retry} /> : !summary.data ? <ActivityIndicator accessibilityLabel={t('ratings.trust.loadingCount')} color={colors.primary} /> : <>
      <Text style={styles.text}>{t('ratings.trust.rating', { value: formatAverage(summary.data.ratingSummary.averages.overall) })}</Text>
      <Text style={styles.text}>{t('ratings.trust.reviewCount', { count: summary.data.ratingSummary.reviewCount })}</Text>
    </>}
    <Text style={styles.text}>{t('ratings.trust.verification')} {ratingStatusLabel(verificationStatus)}</Text>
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
