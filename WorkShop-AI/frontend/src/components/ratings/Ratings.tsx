import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ratingsApi } from '../../api/ratings';
import { useBookingReview, useRatingResource } from '../../hooks/useRatings';
import { formatLocale } from '../../i18n';
import { dimensions, statusLabel } from '../../types/ratings';
import { userMessageText } from '../../utils/errors';
import './ratings.css';

function formatAverage(value: number | null | undefined) {
  return value == null ? '—' : new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

export function BookingReviewForm({ bookingId, providerId, verificationStatus }: { bookingId: string; providerId: string; verificationStatus?: string }) {
  const { t } = useTranslation();
  const state = useBookingReview(bookingId);
  const incomplete = Boolean(state.error && 'key' in state.error && state.error.key === 'ratings.errors.incomplete');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const unrated = dimensions.find(([key]) => !state.ratings[key]);
    if (unrated) event.currentTarget.querySelector<HTMLInputElement>(`input[name="${unrated[0]}"]`)?.focus();
    void state.submit();
  };
  return <section className="business-card week9-ratings">
    <h2>{state.review ? t('ratings.review.yourReview') : t('ratings.review.title')}</h2>
    {state.loading && <p role="status">{t('ratings.review.checking')}</p>}
    {state.error && <p id={`review-error-${bookingId}`} className="error" role="alert">{userMessageText(state.error)}</p>}
    {!state.loading && !state.ready && !state.review && <button type="button" onClick={state.retry}>{t('ratings.review.retryCheck')}</button>}
    {state.review ? <>
      <p role="status">{state.submitted ? t('ratings.review.submitted') : t('ratings.review.alreadyReviewed')}</p>
      {dimensions.map(([key, label]) => <p key={key}>{t('ratings.review.score', { label: t(label), value: state.review![key] })}</p>)}
      {state.review.reviewText && <p>{state.review.reviewText}</p>}
      {state.submitted && <ProviderRatings providerId={providerId} verificationStatus={verificationStatus} />}
    </> : state.ready && <form onSubmit={submit} noValidate>
      {dimensions.map(([key, label]) => <fieldset key={key} disabled={state.busy} aria-describedby={incomplete && !state.ratings[key] ? `review-error-${bookingId}` : undefined}>
        <legend>{t(label)}</legend>
        <div className="week9-stars">{[1, 2, 3, 4, 5].map(value => <label key={value} className={value <= state.ratings[key] ? 'selected' : ''}>
          <input required type="radio" name={key} value={value} checked={state.ratings[key] === value} onChange={() => state.setRatings(current => ({ ...current, [key]: value }))} />
          <span aria-hidden="true">★</span><span className="week9-sr">{t('ratings.review.starOption', { value })}</span>
        </label>)}</div>
      </fieldset>)}
      <label>{t('ratings.review.textLabel')}<textarea maxLength={5000} value={state.text} disabled={state.busy} onChange={event => state.setText(event.target.value)} /></label>
      <button className="primary-action" disabled={state.busy} type="submit">{state.busy ? t('ratings.review.submitting') : t('ratings.review.submit')}</button>
    </form>}
  </section>;
}

function RatingSummaryCard({ providerId }: { providerId: string }) {
  const { t } = useTranslation();
  const { data, error, retry } = useRatingResource(ratingsApi.summary, providerId);
  const summary = data?.ratingSummary;
  return <section className="business-card week9-ratings"><h2>{t('ratings.summary.title')}</h2>
    {error ? <><p role="alert" className="error">{userMessageText(error)}</p><button onClick={retry}>{t('ratings.summary.retry')}</button></> : !summary ? <p role="status">{t('ratings.summary.loading')}</p> : <>
      <p>{t('ratings.summary.reviewCount', { count: summary.reviewCount })}</p>
      {!summary.reviewCount && <p>{t('ratings.summary.noReviews')}</p>}
      {dimensions.map(([, label, key]) => <p key={key}>{t('ratings.review.score', { label: t(label), value: formatAverage(summary.averages[key]) })}</p>)}
      <div aria-label={t('ratings.summary.distribution')}>{[5, 4, 3, 2, 1].map(star => <div className="week9-distribution" key={star}>
        <span>{star} ★</span><progress aria-label={t('ratings.summary.starReviews', { star })} max={summary.reviewCount || 1} value={summary.distribution[star] ?? 0} /><span>{summary.distribution[star] ?? 0}</span>
      </div>)}</div>
    </>}
  </section>;
}

export function TrustScoreCard({ providerId, verificationStatus }: { providerId: string; verificationStatus?: string | null }) {
  const { t } = useTranslation();
  const trust = useRatingResource(ratingsApi.trust, providerId);
  const summary = useRatingResource(ratingsApi.summary, providerId);
  const score = trust.data?.trustScore?.score;
  return <section className="business-card week9-ratings"><h2>{t('ratings.trust.title')}</h2>
    {trust.error ? <><p role="alert" className="error">{userMessageText(trust.error)}</p><button onClick={trust.retry}>{t('ratings.trust.retry')}</button></> : !trust.data ? <p role="status">{t('ratings.trust.loading')}</p> : <>
      <p className="week9-score">{score == null ? '—' : new Intl.NumberFormat(formatLocale()).format(score)} <small>{t('ratings.trust.outOf')}</small></p>
      <p>{t('ratings.trust.dataSufficiency', { status: statusLabel(trust.data.trustScore?.status) })}</p>
    </>}
    {summary.error ? <><p role="alert">{t('ratings.trust.countUnavailable')}</p><button onClick={summary.retry}>{t('ratings.trust.retryCount')}</button></> : !summary.data ? <p role="status">{t('ratings.trust.loadingCount')}</p> : <>
      <p>{t('ratings.trust.rating', { value: formatAverage(summary.data.ratingSummary.averages.overall) })}</p>
      <p>{t('ratings.trust.reviewCount', { count: summary.data.ratingSummary.reviewCount })}</p>
    </>}
    <p>{t('ratings.trust.verification')} <span className={verificationStatus === 'verified' ? 'status-chip completed' : ''}>{statusLabel(verificationStatus)}</span></p>
  </section>;
}

export function ProviderRatings({ providerId, verificationStatus }: { providerId: string; verificationStatus?: string | null }) {
  return <div className="week9-ratings-grid"><RatingSummaryCard providerId={providerId} /><TrustScoreCard providerId={providerId} verificationStatus={verificationStatus} /></div>;
}
