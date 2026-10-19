import { ratingsApi } from '../../api/ratings';
import { useBookingReview, useRatingResource } from '../../hooks/useRatings';
import { dimensions, statusLabel } from '../../types/ratings';
import './ratings.css';
export function BookingReviewForm({ bookingId, providerId, verificationStatus }: { bookingId: string; providerId: string; verificationStatus?: string }) {
  const state = useBookingReview(bookingId);
  return <section className="business-card week9-ratings">
    <h2>{state.review ? 'Your review' : 'Review service'}</h2>
    {state.loading && <p role="status">Checking review…</p>}
    {state.error && <p className="error" role="alert">{state.error}</p>}
    {!state.loading && !state.ready && !state.review && <button type="button" onClick={state.retry}>Retry review check</button>}
    {state.review ? <>
      <p role="status">{state.submitted ? 'Review submitted successfully.' : 'This booking has already been reviewed.'}</p>
      {dimensions.map(([key, label]) => <p key={key}>{label}: {state.review![key]} / 5</p>)}
      {state.review.reviewText && <p>{state.review.reviewText}</p>}
      {state.submitted && <ProviderRatings providerId={providerId} verificationStatus={verificationStatus} />}
    </> : state.ready && <form onSubmit={event => { event.preventDefault(); void state.submit(); }}>
      {dimensions.map(([key, label]) => <fieldset key={key} disabled={state.busy}>
        <legend>{label}</legend>
        <div className="week9-stars">{[1, 2, 3, 4, 5].map(value => <label key={value} className={value <= state.ratings[key] ? 'selected' : ''}>
          <input required type="radio" name={key} value={value} checked={state.ratings[key] === value} onChange={() => state.setRatings(current => ({ ...current, [key]: value }))} />
          <span aria-hidden="true">★</span><span className="week9-sr">{value} of 5</span>
        </label>)}</div>
      </fieldset>)}
      <label>Review (optional)<textarea maxLength={5000} value={state.text} disabled={state.busy} onChange={event => state.setText(event.target.value)} /></label>
      <button className="primary-action" disabled={state.busy} type="submit">{state.busy ? 'Submitting…' : 'Submit review'}</button>
    </form>}
  </section>;
}
function RatingSummaryCard({ providerId }: { providerId: string }) {
  const { data, error, retry } = useRatingResource(ratingsApi.summary, providerId);
  const summary = data?.ratingSummary;
  return <section className="business-card week9-ratings"><h2>Rating summary</h2>
    {error ? <><p role="alert" className="error">{error}</p><button onClick={retry}>Retry ratings</button></> : !summary ? <p role="status">Loading ratings…</p> : <>
      <p>{summary.reviewCount} reviews</p>
      {!summary.reviewCount && <p>No reviews yet.</p>}
      {dimensions.map(([, label, key]) => <p key={key}>{label}: {summary.averages[key]?.toFixed(2) ?? '—'} / 5</p>)}
      <div aria-label="Overall rating distribution">{[5, 4, 3, 2, 1].map(star => <div className="week9-distribution" key={star}>
        <span>{star} ★</span><progress aria-label={`${star} star reviews`} max={summary.reviewCount || 1} value={summary.distribution[star] ?? 0} /><span>{summary.distribution[star] ?? 0}</span>
      </div>)}</div>
    </>}
  </section>;
}
export function TrustScoreCard({ providerId, verificationStatus }: { providerId: string; verificationStatus?: string | null }) {
  const trust = useRatingResource(ratingsApi.trust, providerId);
  const summary = useRatingResource(ratingsApi.summary, providerId);
  return <section className="business-card week9-ratings"><h2>Trust Score</h2>
    {trust.error ? <><p role="alert" className="error">{trust.error}</p><button onClick={trust.retry}>Retry Trust Score</button></> : !trust.data ? <p role="status">Loading Trust Score…</p> : <>
      <p className="week9-score">{trust.data.trustScore?.score ?? '—'} <small>/ 100</small></p>
      <p>Data sufficiency: {statusLabel(trust.data.trustScore?.status)}</p>
    </>}
    {summary.error ? <><p role="alert">Rating and review count unavailable.</p><button onClick={summary.retry}>Retry review count</button></> : !summary.data ? <p role="status">Loading review count…</p> : <>
      <p>Rating: {summary.data.ratingSummary.averages.overall?.toFixed(2) ?? '—'} / 5</p>
      <p>Review Count: {summary.data.ratingSummary.reviewCount}</p>
    </>}
    <p>Verification: <span className={verificationStatus === 'verified' ? 'status-chip completed' : ''}>{statusLabel(verificationStatus)}</span></p>
  </section>;
}
export function ProviderRatings({ providerId, verificationStatus }: { providerId: string; verificationStatus?: string | null }) {
  return <div className="week9-ratings-grid"><RatingSummaryCard providerId={providerId} /><TrustScoreCard providerId={providerId} verificationStatus={verificationStatus} /></div>;
}
