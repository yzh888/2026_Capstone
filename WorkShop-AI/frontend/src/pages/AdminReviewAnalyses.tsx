import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { reviewAnalysesApi, type AnalysisSummary, type ReviewAnalysis } from '../api/reviewAnalyses';
import { ApiError } from '../api/client';
import type { Pagination, Review } from '../types/api';
import i18n, { formatLocale } from '../i18n';
import { messageForError } from '../utils/errors';
import './adminReviewAnalyses.css';

const percent = (value: number | null) => value === null ? '—' : new Intl.NumberFormat(formatLocale(), { style: 'percent', maximumFractionDigits: 2 }).format(value);
const formatNumber = (value: number) => new Intl.NumberFormat(formatLocale(), { maximumFractionDigits: 20 }).format(value);
const RISK_REASON_KEYS: Record<string, string> = {
  'High rating conflicts with negative review sentiment.': 'highRatingNegative',
  'Low rating conflicts with positive review sentiment.': 'lowRatingPositive',
  'Overall rating differs substantially from the detailed ratings.': 'inconsistentRatings',
  'Review text is too short to provide much supporting detail.': 'shortReview',
  'Review text contains unusually repetitive wording.': 'repetitiveReview',
  'Review contains several generic promotional phrases.': 'promotionalReview',
  'Reviewer has no earlier reviews in the available history.': 'firstReview',
  'Provider received an unusually high number of reviews in 24 hours.': 'reviewBurst',
  'Provider received several reviews in a 24-hour period.': 'severalReviews',
  'Review was submitted very soon after booking completion.': 'earlyReview',
};

function analysisLabel(value: string, field: 'strengths' | 'complaints' | 'suspiciousReasons') {
  const key = field === 'suspiciousReasons'
    ? RISK_REASON_KEYS[value] && `admin.aiReviews.riskReasons.${RISK_REASON_KEYS[value]}`
    : `admin.aiReviews.aspects.${value}`;
  return key && i18n.exists(key) ? i18n.t(key as never) as string : value;
}

function ReadError({ error }: { error: unknown }) {
  const { t } = useTranslation();
  return <p className="error" role="alert">{error instanceof ApiError && error.code === 'REVIEW_ANALYSIS_DISABLED' ? t('admin.aiReviews.disabled') : messageForError(error)}</p>;
}

function AnalysisDetail({ reviewId }: { reviewId: string }) {
  const { t } = useTranslation();
  const [result, setResult] = useState<ReviewAnalysis | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null); setError(null);
    void reviewAnalysesApi.analysis(reviewId, controller.signal)
      .then(({ analysis }) => { if (!controller.signal.aborted) setResult(analysis); })
      .catch((caught) => { if (!controller.signal.aborted) setError(caught); });
    return () => controller.abort();
  }, [reviewId, revision]);
  return <div className="admin-ai-analysis">
    {error != null && <ReadError error={error} />}
    {!result && error == null && <p role="status">{t('admin.aiReviews.loading')}</p>}
    {result && <>
      <p><strong>{t('admin.aiReviews.statusLabel')}: </strong>{t(`admin.aiReviews.status.${result.status}`)}</p>
      {result.status !== 'completed' && <p>{t(`admin.aiReviews.explanation.${result.status}`)}</p>}
      {result.status !== 'not_queued' && result.lastErrorCode && <p>{t('admin.aiReviews.errorCode')}: {result.lastErrorCode}</p>}
      {result.status === 'completed' && <>
        <dl className="admin-provider-detail-grid">
          <div><dt>{t('admin.aiReviews.sentiment')}</dt><dd>{result.sentiment ? t(`admin.aiReviews.sentiments.${result.sentiment}`) : '—'}</dd></div>
          <div><dt>{t('admin.aiReviews.confidence')}</dt><dd>{percent(result.sentimentScore)}</dd></div>
          <div><dt>{t('admin.aiReviews.risk')}</dt><dd>{percent(result.fakeRiskScore)}</dd></div>
          <div><dt>{t('admin.aiReviews.flag')}</dt><dd>{result.isSuspicious === null ? '—' : t(result.isSuspicious ? 'admin.aiReviews.flagged' : 'admin.aiReviews.unflagged')}</dd></div>
          <div><dt>{t('admin.aiReviews.threshold')}</dt><dd>{result.riskThreshold === null ? '—' : formatNumber(result.riskThreshold)}</dd></div>
          <div><dt>{t('admin.aiReviews.policy')}</dt><dd>{result.riskPolicyVersion ?? '—'}</dd></div>
          <div><dt>{t('admin.aiReviews.model')}</dt><dd>{result.modelVersion ?? '—'}</dd></div>
          <div><dt>{t('admin.aiReviews.analyzedAt')}</dt><dd>{result.analyzedAt ? new Intl.DateTimeFormat(formatLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(result.analyzedAt)) : '—'}</dd></div>
        </dl>
        {(['strengths', 'complaints', 'suspiciousReasons'] as const).map((field) => <div key={field}><h4>{t(`admin.aiReviews.${field}`)}</h4>{result[field].length ? <ul>{result[field].map((label, index) => <li key={index}>{analysisLabel(label, field)}</li>)}</ul> : <p>{t('admin.aiReviews.none')}</p>}</div>)}
        <p>{t('admin.aiReviews.screeningNote')}</p>
      </>}
    </>}
    <button type="button" className="admin-secondary-action" onClick={() => setRevision((value) => value + 1)}>{t('admin.aiReviews.refreshAnalysis')}</button>
  </div>;
}

function ReviewList({ providerId }: { providerId: string }) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ reviews: Review[]; pagination: Pagination } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null); setError(null); setSelected(null);
    void reviewAnalysesApi.reviews(providerId, page, controller.signal)
      .then((response) => { if (!controller.signal.aborted) setData(response); })
      .catch((caught) => { if (!controller.signal.aborted) setError(caught); });
    return () => controller.abort();
  }, [providerId, page, revision]);
  return <>
    <h3>{t('admin.aiReviews.reviews')}</h3>
    {error != null && <><ReadError error={error} /><button type="button" onClick={() => setRevision((value) => value + 1)}>{t('admin.aiReviews.retry')}</button></>}
    {!data && error == null && <p role="status">{t('admin.aiReviews.loading')}</p>}
    {data && <>
      {!data.reviews.length && <p>{t('admin.aiReviews.empty')}</p>}
      {data.reviews.map((review) => <article className="admin-ai-review" key={review.id}>
        <p><strong>{t('admin.aiReviews.rating', { rating: formatNumber(review.overallRating) })}</strong></p>
        <p className="admin-ai-review-text">{review.reviewText || t('admin.aiReviews.noText')}</p>
        <p className="admin-ai-review-id">{t('admin.aiReviews.reviewId')}: {review.id}</p>
        <button type="button" className="admin-secondary-action" aria-expanded={selected === review.id} aria-controls={`analysis-${review.id}`} onClick={() => setSelected(selected === review.id ? null : review.id)}>{t(selected === review.id ? 'admin.aiReviews.close' : 'admin.aiReviews.inspect')}</button>
        {selected === review.id && <div id={`analysis-${review.id}`}><AnalysisDetail key={review.id} reviewId={review.id} /></div>}
      </article>)}
      <nav className="admin-ai-pagination" aria-label={t('admin.aiReviews.pagination')}>
        <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('admin.aiReviews.previous')}</button>
        <span>{t('admin.aiReviews.page', { page: formatNumber(page), total: formatNumber(Math.max(1, data.pagination.totalPages)) })}</span>
        <button type="button" disabled={page >= data.pagination.totalPages} onClick={() => setPage(page + 1)}>{t('admin.aiReviews.next')}</button>
      </nav>
    </>}
  </>;
}

function ProviderAnalyses({ providerId }: { providerId: string }) {
  const { t } = useTranslation();
  const [summary, setSummary] = useState<AnalysisSummary | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setSummary(null); setError(null);
    void reviewAnalysesApi.summary(providerId, controller.signal)
      .then((response) => { if (!controller.signal.aborted) setSummary(response.summary); })
      .catch((caught) => { if (!controller.signal.aborted) setError(caught); });
    return () => controller.abort();
  }, [providerId, revision]);
  return <section className="admin-panel admin-provider-detail-wide" aria-label={t('admin.aiReviews.title')}>
    <header><div><h2>{t('admin.aiReviews.title')}</h2><p>{t('admin.aiReviews.copy')}</p></div><button type="button" className="admin-secondary-action" onClick={() => setRevision((value) => value + 1)}>{t('admin.aiReviews.refresh')}</button></header>
    {error != null && <ReadError error={error} />}
    {!summary && error == null && <p role="status">{t('admin.aiReviews.loading')}</p>}
    {summary && <>
      <dl className="admin-provider-detail-grid">
        {(['totalReviewCount', 'completedCount', 'pendingCount', 'processingCount', 'failedCount', 'skippedCount', 'notQueuedCount', 'suspiciousCount'] as const).map((field) => <div key={field}><dt>{t(`admin.aiReviews.${field}`)}</dt><dd>{formatNumber(summary[field])}</dd></div>)}
        {(['analysisCoverage', 'suspiciousRatio', 'averageFakeRiskScore'] as const).map((field) => <div key={field}><dt>{t(`admin.aiReviews.${field}`)}</dt><dd>{percent(summary[field])}</dd></div>)}
      </dl>
      <h3>{t('admin.aiReviews.sentiment')}</h3>
      <dl className="admin-provider-detail-grid">{(['positive', 'negative', 'neutral', 'mixed'] as const).map((sentiment) => <div key={sentiment}><dt>{t(`admin.aiReviews.sentiments.${sentiment}`)}</dt><dd>{formatNumber(summary.sentimentCounts[sentiment])}</dd></div>)}</dl>
      <p>{t('admin.aiReviews.denominator')}</p>
    </>}
    <ReviewList key={`${providerId}:${revision}`} providerId={providerId} />
  </section>;
}

export function AdminReviewAnalyses({ providerId }: { providerId: string }) {
  return <ProviderAnalyses key={providerId} providerId={providerId} />;
}
