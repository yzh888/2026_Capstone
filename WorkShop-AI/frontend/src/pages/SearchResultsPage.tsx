import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { searchApi, type SearchQuery } from '../api/search';
import { SearchResultCard } from '../components/search/SearchResultCard';
import { SearchEmptyState, SearchErrorState, SearchResultsSkeleton } from '../components/search/SearchResultsStates';
import type { SearchResponse } from '../types/api';
import '../search.css';

function optionalNumber(params: URLSearchParams, key: string) {
  const value = params.get(key);
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function searchQueryFromParams(params: URLSearchParams): SearchQuery {
  const lat = optionalNumber(params, 'lat');
  const lng = optionalNumber(params, 'lng');
  const hasCoordinates = lat !== undefined && lng !== undefined;

  return {
    q: params.get('q')?.trim() || undefined,
    categoryId: params.get('categoryId') || undefined,
    lat: hasCoordinates ? lat : undefined,
    lng: hasCoordinates ? lng : undefined,
    radiusKm: hasCoordinates ? optionalNumber(params, 'radiusKm') : undefined,
    page: optionalNumber(params, 'page'),
    limit: optionalNumber(params, 'limit'),
  };
}

export function SearchResultsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const serializedParams = searchParams.toString();
  const [queryInput, setQueryInput] = useState(() => searchParams.get('q') ?? '');
  const [queryError, setQueryError] = useState('');
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [retryCount, setRetryCount] = useState(0);
  const resultsTopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQueryInput(new URLSearchParams(serializedParams).get('q') ?? '');
  }, [serializedParams]);

  useEffect(() => {
    const controller = new AbortController();
    const currentParams = new URLSearchParams(serializedParams);
    setStatus('loading');

    searchApi.search(searchQueryFromParams(currentParams), controller.signal)
      .then((nextResponse) => {
        setResponse(nextResponse);
        setStatus('success');
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error('Search request failed', error);
        setStatus('error');
      });

    return () => controller.abort();
  }, [serializedParams, retryCount]);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = queryInput.trim();
    if (!query) {
      setQueryError('Enter a service or describe what you need.');
      return;
    }

    const next = new URLSearchParams(searchParams);
    next.set('q', query);
    next.delete('page');
    next.delete('category');
    setQueryError('');
    setSearchParams(next);
  };

  const changePage = (page: number) => {
    const next = new URLSearchParams(searchParams);
    next.set('page', String(page));
    setSearchParams(next);
    resultsTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const clearSearch = () => {
    setQueryInput('');
    setSearchParams(new URLSearchParams());
  };

  const query = searchParams.get('q')?.trim() ?? '';
  const location = searchParams.get('location');
  const pagination = response?.pagination;
  const results = response?.results ?? [];

  return <main className="search-results-page">
    <div className="search-results-shell">
      <div className="search-results-breadcrumb"><Link to={`/search${serializedParams ? `?${serializedParams}` : ''}`}>← Search Home</Link></div>

      <section className="search-results-toolbar" aria-label="Update service search">
        <form onSubmit={submitSearch} noValidate>
          <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></svg>
          <label className="search-results-query" htmlFor="results-search-query">
            <span>Service search</span>
            <input id="results-search-query" value={queryInput} onChange={(event) => { setQueryInput(event.target.value); setQueryError(''); }} placeholder="Search for a service" aria-invalid={Boolean(queryError)} />
          </label>
          {location ? <div className="search-results-location"><span>Near</span><strong>{location}</strong></div> : null}
          <button type="submit">Search</button>
        </form>
        {queryError ? <p className="search-error" role="alert">{queryError}</p> : null}
      </section>

      <div className="search-results-main" ref={resultsTopRef}>
        <header className="search-results-summary">
          <div>
            <p className="search-eyebrow">Local service discovery</p>
            <h1>{query ? <>Results for “{query}”</> : 'Available services'}</h1>
          </div>
          {status === 'success' && pagination ? <p><strong>{pagination.total}</strong> {pagination.total === 1 ? 'service' : 'services'} found</p> : null}
        </header>

        {/* Part 3 filters and sort controls can be inserted between this summary and list. */}

        {status === 'loading' ? <SearchResultsSkeleton /> : null}
        {status === 'error' ? <SearchErrorState onRetry={() => setRetryCount((count) => count + 1)} /> : null}
        {status === 'success' && results.length === 0 ? <SearchEmptyState onClear={clearSearch} /> : null}
        {status === 'success' && results.length > 0 ? <div className="search-results-list">
          {results.map((result) => <SearchResultCard result={result} key={result.serviceId} />)}
        </div> : null}

        {status === 'success' && pagination && pagination.totalPages > 1 ? <nav className="search-pagination" aria-label="Search results pages">
          <button type="button" onClick={() => changePage(pagination.page - 1)} disabled={pagination.page <= 1}>← Previous</button>
          <span>Page <strong>{pagination.page}</strong> of {pagination.totalPages}</span>
          <button type="button" onClick={() => changePage(pagination.page + 1)} disabled={pagination.page >= pagination.totalPages}>Next →</button>
        </nav> : null}
      </div>
    </div>
  </main>;
}
