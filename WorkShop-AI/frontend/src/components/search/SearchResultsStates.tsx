import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export function SearchResultsSkeleton() {
  const { t } = useTranslation();
  return <div className="search-results-list" aria-label={t('search.states.loading')} aria-busy="true">
    {[1, 2, 3].map((item) => <div className="search-results-skeleton" key={item} aria-hidden="true">
      <span className="search-results-skeleton-visual" />
      <span className="search-results-skeleton-content"><i /><i /><i /><i /></span>
    </div>)}
  </div>;
}

export function SearchEmptyState({ onClear, searchParams }: { onClear: () => void; searchParams?: URLSearchParams }) {
  const { t } = useTranslation();
  return <section className="search-results-empty">
    <span className="search-results-state-mark" aria-hidden="true">⌕</span>
    <p className="search-eyebrow">{t('search.states.emptyEyebrow')}</p>
    <h2>{t('search.states.emptyTitle')}</h2>
    <p>{t('search.states.emptyBody')}</p>
    <div className="search-results-state-actions">
      <button type="button" onClick={onClear}>{t('search.states.clearFilters')}</button>
      <Link to={`/customer/search${searchParams?.size ? `?${searchParams}` : ''}`}>{t('search.states.backHome')}</Link>
    </div>
  </section>;
}

export function SearchErrorState({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return <section className="search-results-error" role="alert">
    <span className="search-results-state-mark" aria-hidden="true">!</span>
    <p className="search-eyebrow">{t('search.states.errorEyebrow')}</p>
    <h2>{t('search.states.errorTitle')}</h2>
    <p>{t('search.states.errorBody')}</p>
    <button type="button" onClick={onRetry}>{t('search.states.retry')}</button>
  </section>;
}
