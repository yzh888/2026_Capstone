import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { categoriesApi } from '../api/categories';
import { searchApi, type SearchQuery } from '../api/search';
import { SearchActiveFilters, SearchFiltersSidebar, type SearchFilterUpdates } from '../components/search/SearchFilters';
import { SearchResultCard } from '../components/search/SearchResultCard';
import { ServiceDetailModal } from '../components/search/ServiceDetailModal';
import { SearchEmptyState, SearchErrorState, SearchResultsSkeleton } from '../components/search/SearchResultsStates';
import { useLocations } from '../hooks/useLocations';
import type { Category, SearchResponse, SearchResult, RecommendationResponse } from '../types/api';
import { formatLocationLabel } from '../utils/location';
import '../search.css';
import { recommendationApi } from '../api/recommendations';

function optionalNumber(params: URLSearchParams, key: string) {
  const value = params.get(key);
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const searchSorts = ['newest', 'price_asc', 'price_desc', 'rating_desc', 'distance_asc'] as const;

function optionalMinorUnits(params: URLSearchParams, key: string) {
  const value = optionalNumber(params, key);
  return value !== undefined && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function optionalSort(params: URLSearchParams, hasCoordinates: boolean): SearchQuery['sort'] {
  const value = params.get('sort');
  if (!searchSorts.some((sort) => sort === value)) return undefined;
  if (value === 'distance_asc' && !hasCoordinates) return undefined;
  return value as SearchQuery['sort'];
}

export function searchQueryFromParams(params: URLSearchParams): SearchQuery {
  const lat = optionalNumber(params, 'lat');
  const lng = optionalNumber(params, 'lng');
  const hasCoordinates = lat !== undefined && lng !== undefined;
  const availableOn = /^\d{4}-\d{2}-\d{2}$/.test(params.get('availableOn') ?? '') ? params.get('availableOn') ?? undefined : undefined;
  const minPrice = optionalMinorUnits(params, 'minPrice');
  const maxPriceCandidate = optionalMinorUnits(params, 'maxPrice');
  const maxPrice = minPrice !== undefined && maxPriceCandidate !== undefined && maxPriceCandidate < minPrice ? undefined : maxPriceCandidate;

  return {
    q: params.get('q')?.trim() || undefined,
    categoryId: params.get('categoryId') || undefined,
    lat: hasCoordinates ? lat : undefined,
    lng: hasCoordinates ? lng : undefined,
    radiusKm: hasCoordinates ? optionalNumber(params, 'radiusKm') : undefined,
    minPrice,
    maxPrice,
    minRating: optionalNumber(params, 'minRating'),
    availableOn,
    availableTime: availableOn ? params.get('availableTime') || undefined : undefined,
    verificationStatus: params.get('verificationStatus') === 'verified' ? 'verified' : undefined,
    sort: optionalSort(params, hasCoordinates),
    page: optionalNumber(params, 'page'),
    limit: optionalNumber(params, 'limit'),
  };
}

export function SearchResultsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const serializedParams = searchParams.toString();
  const [queryInput, setQueryInput] = useState(() => searchParams.get('q') ?? '');
  const [queryError, setQueryError] = useState('');

  const [response, setResponse] = useState<SearchResponse | RecommendationResponse | null>(null);

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesStatus, setCategoriesStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [retryCount, setRetryCount] = useState(0);
  const [selectedService, setSelectedService] = useState<SearchResult | null>(null);
  const serviceDetailTriggerRef = useRef<HTMLButtonElement | null>(null);
  const resultsTopRef = useRef<HTMLDivElement>(null);
  const { locations: bookingLocations, selectableLocations: locations, status: locationsStatus } = useLocations();

  useEffect(() => {
    setQueryInput(new URLSearchParams(serializedParams).get('q') ?? '');
  }, [serializedParams]);

  useEffect(() => {
    const controller = new AbortController();
    categoriesApi.list(controller.signal)
      .then((nextResponse) => {
        setCategories(nextResponse.categories);
        setCategoriesStatus('success');
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error('Category request failed', error);
        setCategoriesStatus('error');
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const currentParams = new URLSearchParams(serializedParams);
    const currentQuery = searchQueryFromParams(currentParams);

    setStatus('loading');

    const selectedCategory = categories.find(
      (category) => category.id === currentQuery.categoryId,
    );

    const aiText =
      currentQuery.q ||
      selectedCategory?.name ||
      '';

    const hasCoordinates =
      currentQuery.lat !== undefined &&
      currentQuery.lng !== undefined;

    const hasUnsupportedAiFilters =
      currentQuery.minRating !== undefined ||
      currentQuery.verificationStatus !== undefined ||
      (
        currentQuery.sort !== undefined &&
        currentQuery.sort !== 'newest'
      ) ||
      (currentQuery.page ?? 1) > 1;

    const canUseAi =
      Boolean(aiText) &&
      hasCoordinates &&
      !hasUnsupportedAiFilters &&
      (
        currentQuery.categoryId === undefined ||
        selectedCategory !== undefined
      );

    const request = canUseAi
      ? recommendationApi.recommend(
        {
          text: aiText,
          categorySlug: selectedCategory?.slug,

          latitude: currentQuery.lat!,
          longitude: currentQuery.lng!,

          budgetMinMinor: currentQuery.minPrice,
          budgetMaxMinor: currentQuery.maxPrice,

          preferredDate: currentQuery.availableOn,
          preferredTime: currentQuery.availableTime,

          urgency: 'normal',
          k: 40,

          requireAvailability:
            currentQuery.availableOn !== undefined,
        },
        controller.signal,
      )
      : searchApi.search(
        currentQuery,
        controller.signal,
      );

    request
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
  }, [
    serializedParams,
    retryCount,
    categories,
  ]);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = queryInput.trim();

    if (!query) {

      setQueryError('');
      setQueryInput('');

      setSearchParams(new URLSearchParams({ page: '1' }));
      return;
    }

    const next = new URLSearchParams(searchParams);
    next.set('q', query);
    next.set('page', '1');
    next.delete('category');
    next.delete('categoryId');

    setQueryError('');
    if (next.toString() !== serializedParams) {
      setSearchParams(next);
    }
  };

  const changeFilters = (updates: SearchFilterUpdates) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([key, value]) => {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    });
    next.set('page', '1');
    if (next.toString() !== serializedParams) setSearchParams(next);
  };

  const clearFilters = () => {
    const next = new URLSearchParams(searchParams);
    ['category', 'categoryId', 'locationId', 'location', 'lat', 'lng', 'radiusKm', 'minPrice', 'maxPrice', 'minRating', 'availableOn', 'availableTime', 'verificationStatus', 'sort'].forEach((key) => next.delete(key));
    next.set('page', '1');
    if (next.toString() !== serializedParams) setSearchParams(next);
  };

  const changeLocation = (locationId: string) => {
    if (!locationId) {
      changeFilters({
        locationId: null,
        location: null,
        lat: null,
        lng: null,
        radiusKm: null,
        ...(searchParams.get('sort') === 'distance_asc' ? { sort: null } : {}),
      });
      return;
    }

    const selected = locations.find((location) => location.id === locationId);
    if (!selected || selected.latitude === null || selected.longitude === null) return;
    changeFilters({
      locationId: selected.id,
      location: formatLocationLabel(selected),
      lat: String(selected.latitude),
      lng: String(selected.longitude),
      radiusKm: searchParams.get('radiusKm') || '10',
    });
  };

  const changePage = (page: number) => {
    const next = new URLSearchParams(searchParams);
    next.set('page', String(page));
    if (next.toString() !== serializedParams) setSearchParams(next);
    resultsTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openServiceDetails = (service: SearchResult, trigger: HTMLButtonElement) => {
    serviceDetailTriggerRef.current = trigger;
    setSelectedService(service);
  };

  const closeServiceDetails = useCallback(() => {
    setSelectedService(null);
    window.requestAnimationFrame(() => serviceDetailTriggerRef.current?.focus());
  }, []);

  const query = searchParams.get('q')?.trim() ?? '';
  const lat = optionalNumber(searchParams, 'lat');
  const lng = optionalNumber(searchParams, 'lng');
  const hasCoordinates = lat !== undefined && lng !== undefined;
  const selectedLocation = locations.find((location) => location.id === searchParams.get('locationId'));
  const locationLabel = searchParams.get('location') || (selectedLocation ? formatLocationLabel(selectedLocation) : hasCoordinates ? 'Selected location' : '');
  const sort = optionalSort(searchParams, hasCoordinates) ?? 'newest';
  const pagination = response?.pagination;
  const results = response?.results ?? [];

  const isAiResults = response !== null && 'recommendationMethod' in response && response.recommendationMethod === 'ai_v2';


  return <><main className="search-results-page">
    <div className="search-results-shell">
      <div className="search-results-breadcrumb"><Link to={`/search${serializedParams ? `?${serializedParams}` : ''}`}>← Search Home</Link></div>

      <section className="search-results-toolbar" aria-label="Update service search">
        <form onSubmit={submitSearch} noValidate>
          <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></svg>
          <label className="search-results-query" htmlFor="results-search-query">
            <span>Service search</span>
            <input id="results-search-query" value={queryInput} onChange={(event) => { setQueryInput(event.target.value); setQueryError(''); }} placeholder="Search for a service" aria-invalid={Boolean(queryError)} />
          </label>
          {locationLabel ? <div className="search-results-location"><span>Near</span><strong>{locationLabel}</strong></div> : null}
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

        <SearchActiveFilters params={searchParams} categories={categories} locations={locations} hasCoordinates={hasCoordinates} onChange={changeFilters} onClear={clearFilters} />

        <div className="search-results-layout">
          <SearchFiltersSidebar
            params={searchParams}
            categories={categories}
            categoriesStatus={categoriesStatus}
            locations={locations}
            locationsStatus={locationsStatus}
            hasCoordinates={hasCoordinates}
            onLocationChange={changeLocation}
            onChange={changeFilters}
            onClear={clearFilters}
          />

          <section className="search-results-content" aria-label="Search results">
            <div className="search-results-controls">
              {isAiResults ? (
                <span className="search-ai-status">
                  ⭐ Results ranked by AI-recommendation
                </span>
              ) : null}

              <label className="search-sort" htmlFor="search-sort-select"><span>Sort by</span>
                <select id="search-sort-select" value={sort} onChange={(event) => changeFilters({ sort: event.target.value === 'newest' ? null : event.target.value })}>
                  <option value="newest">Newest</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                  <option value="rating_desc">Rating</option>
                  <option value="distance_asc" disabled={!hasCoordinates}>Distance</option>
                </select>
              </label>
            </div>

            {status === 'loading' ? <SearchResultsSkeleton /> : null}
            {status === 'error' ? <SearchErrorState onRetry={() => setRetryCount((count) => count + 1)} /> : null}
            {status === 'success' && results.length === 0 ? <SearchEmptyState onClear={clearFilters} /> : null}
            {status === 'success' && results.length > 0 ? <div className="search-results-list">
              {results.map((result) => <SearchResultCard result={result} onViewDetails={openServiceDetails} key={result.serviceId} />)}
            </div> : null}

            {status === 'success' && pagination && pagination.totalPages > 1 ? <nav className="search-pagination" aria-label="Search results pages">
              <button type="button" onClick={() => changePage(pagination.page - 1)} disabled={pagination.page <= 1}>← Previous</button>
              <span>Page <strong>{pagination.page}</strong> of {pagination.totalPages}</span>
              <button type="button" onClick={() => changePage(pagination.page + 1)} disabled={pagination.page >= pagination.totalPages}>Next →</button>
            </nav> : null}
          </section>
        </div>
      </div>
    </div>
  </main>
    {selectedService ? <ServiceDetailModal key={selectedService.serviceId} service={selectedService} locations={bookingLocations} locationsStatus={locationsStatus} onClose={closeServiceDetails} /> : null}
  </>;
}
