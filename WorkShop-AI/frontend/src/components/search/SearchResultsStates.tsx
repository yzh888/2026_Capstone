import { Link } from 'react-router-dom';

export function SearchResultsSkeleton() {
  return <div className="search-results-list" aria-label="Loading search results" aria-busy="true">
    {[1, 2, 3].map((item) => <div className="search-results-skeleton" key={item} aria-hidden="true">
      <span className="search-results-skeleton-visual" />
      <span className="search-results-skeleton-content"><i /><i /><i /><i /></span>
    </div>)}
  </div>;
}

export function SearchEmptyState({ onClear }: { onClear: () => void }) {
  return <section className="search-results-empty">
    <span className="search-results-state-mark" aria-hidden="true">⌕</span>
    <p className="search-eyebrow">No matches this time</p>
    <h2>No services found</h2>
    <p>Try a broader description, clear the current search, or explore another category.</p>
    <div className="search-results-state-actions">
      <button type="button" onClick={onClear}>Clear search</button>
      <Link to="/search">Back to Search Home</Link>
    </div>
  </section>;
}

export function SearchErrorState({ onRetry }: { onRetry: () => void }) {
  return <section className="search-results-error" role="alert">
    <span className="search-results-state-mark" aria-hidden="true">!</span>
    <p className="search-eyebrow">Something went wrong</p>
    <h2>We couldn’t load search results</h2>
    <p>Please check your connection and try again.</p>
    <button type="button" onClick={onRetry}>Retry</button>
  </section>;
}
