import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { categoriesApi } from '../api/categories';
import { searchApi } from '../api/search';
import { SearchActiveFilters, SearchFiltersSidebar, type SearchFilterUpdates } from '../components/search/SearchFilters';
import { SearchResultCard } from '../components/search/SearchResultCard';
import { ServiceDetailModal } from '../components/search/ServiceDetailModal';
import { SearchEmptyState, SearchErrorState, SearchResultsSkeleton } from '../components/search/SearchResultsStates';
import { useLocations } from '../hooks/useLocations';
import type { Category, SearchLocation, SearchResponse, SearchResult } from '../types/api';
import { searchLocationFromParams } from '../utils/searchLocation';
import { subscribeComparison, selectedComparisonServices, cacheSearchResponse, cachedSearchResponse, comparisonSelectionIds, setComparisonSelection } from '../utils/searchComparison';
import { userMessageText, type UserMessage } from '../utils/errors';
import { ordinarySearchParams, searchQueryFromParams } from '../utils/plainSearch';
export { searchQueryFromParams } from '../utils/plainSearch';

export function SearchResultsPage() {
  const { t } = useTranslation();
  const [rawSearchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const serializedParams = ordinarySearchParams(rawSearchParams).toString();
  const searchParams = useMemo(() => new URLSearchParams(serializedParams), [serializedParams]);
  useEffect(() => {
    if (rawSearchParams.toString() !== serializedParams) {
      const compareAction = (location.state as { compareAction?: unknown } | null)?.compareAction;
      setSearchParams(searchParams, { replace: true, state: compareAction ? { compareAction } : null });
    }
  }, [rawSearchParams, serializedParams, searchParams, setSearchParams]);
  const [queryInput, setQueryInput] = useState(() => searchParams.get('q') ?? '');
  const [queryError, setQueryError] = useState('');

  const [response, setResponse] = useState<SearchResponse | null>(() => cachedSearchResponse(searchParams.toString()));

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesStatus, setCategoriesStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [retryCount, setRetryCount] = useState(0);
  const [selectedService, setSelectedService] = useState<SearchResult | null>(null);
  const [selectedServiceStep, setSelectedServiceStep] = useState<'detail' | 'booking'>('detail');
  const [comparisonIds, setComparisonIds] = useState<string[]>(() => comparisonSelectionIds(searchParams.toString()));
  const [comparisonMessage, setComparisonMessage] = useState<UserMessage | null>(null);
  useEffect(() => subscribeComparison(() => setComparisonIds(comparisonSelectionIds())), []);
  const comparisonBarRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const navbar = document.querySelector<HTMLElement>('.customer-navbar');
    if (!navbar || typeof ResizeObserver === 'undefined') return;
    // Keep the sticky panel below the actual navbar, including wrapped translations.
    const updateOffset = () => {
      const top = Number.parseFloat(getComputedStyle(navbar).top) || 0;
      comparisonBarRef.current?.style.setProperty('--comparison-sticky-top', `${top + navbar.offsetHeight + 12}px`);
    };
    const observer = new ResizeObserver(updateOffset);
    observer.observe(navbar);
    window.addEventListener('resize', updateOffset);
    updateOffset();
    return () => { observer.disconnect(); window.removeEventListener('resize', updateOffset); };
  }, []);
  const serviceDetailTriggerRef = useRef<HTMLButtonElement | null>(null);
  const resultsTopRef = useRef<HTMLDivElement>(null);
  const { locations: bookingLocations, status: locationsStatus } = useLocations();

  useEffect(() => {
    setQueryInput(new URLSearchParams(serializedParams).get('q') ?? '');
  }, [serializedParams]);

  useEffect(() => {
    setComparisonIds(comparisonSelectionIds(serializedParams));
    setComparisonMessage(null);
  }, [serializedParams]);

  useEffect(() => {
    let active = true;
    categoriesApi.list()
      .then((nextResponse) => {
        if (!active) return;
        setCategories(nextResponse.categories);
        setCategoriesStatus('success');
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error('Category request failed', error);
        setCategoriesStatus('error');
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const cached = retryCount === 0 ? cachedSearchResponse(serializedParams) : null;
    if (cached) { setResponse(cached); setStatus('success'); return () => { active = false; controller.abort(); }; }
    setResponse(null);
    setStatus('loading');
    searchApi.search(searchQueryFromParams(new URLSearchParams(serializedParams)), controller.signal)
      .then(nextResponse => {
        if (!active) return;
        setResponse(nextResponse); cacheSearchResponse(serializedParams, nextResponse); setStatus('success');
      })
      .catch(() => { if (active) setStatus('error'); });
    return () => { active = false; controller.abort(); };
  }, [serializedParams, retryCount]);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = queryInput.trim();

    const next = new URLSearchParams(searchParams);
    if (query) next.set('q', query); else next.delete('q');
    next.set('page', '1');

    setQueryError('');
    if (next.toString() !== serializedParams) {
      setSearchParams(ordinarySearchParams(next));
    }
  };

  const changeFilters = (updates: SearchFilterUpdates) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([key, value]) => {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    });
    next.set('page', '1');
    if (next.toString() !== serializedParams) setSearchParams(ordinarySearchParams(next));
  };

  const clearFilters = () => {
    const next = new URLSearchParams(searchParams);
    ['category', 'categoryId', 'locationId', 'location', 'lat', 'lng', 'radiusKm', 'minPrice', 'maxPrice', 'minRating', 'availableOn', 'availableTime', 'verificationStatus', 'sort'].forEach((key) => next.delete(key));
    next.set('page', '1');
    if (next.toString() !== serializedParams) setSearchParams(ordinarySearchParams(next));
  };

  const changeLocation = (location: SearchLocation | null,) => {
    if (!location) {
      changeFilters({
        locationId: null,
        location: null,
        lat: null,
        lng: null,
        radiusKm: null,
        ...(searchParams.get('sort') ===
        'distance_asc'
          ? { sort: null }
          : {}),
      });
      return;
    }
    changeFilters({
      locationId: null,
      location: location.label,
      lat: String(location.latitude),
      lng: String(location.longitude),
      radiusKm:
        searchParams.get('radiusKm') ||
        '10',
    });
  };

  const changePage = (page: number) => {
    const next = new URLSearchParams(searchParams);
    next.set('page', String(page));
    if (next.toString() !== serializedParams) setSearchParams(ordinarySearchParams(next));
    resultsTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openServiceDetails = (service: SearchResult, trigger: HTMLButtonElement) => {
    serviceDetailTriggerRef.current = trigger;
    setSelectedService(service);
  };

  useEffect(() => {
    const action = (location.state as { compareAction?: { serviceId?: string; step?: 'detail' | 'booking' } } | null)?.compareAction;
    if (!action?.serviceId) return;
    const service = selectedComparisonServices().find((result) => result.serviceId === action.serviceId) ?? (response && 'results' in response ? response.results.find((result) => result.serviceId === action.serviceId) : undefined);
    if (service) {
      setSelectedServiceStep(action.step === 'booking' ? 'booking' : 'detail');
      setSelectedService(service);
    }
  }, [location.state, response]);

  const toggleComparison = (service: SearchResult) => {
    const isSelected = comparisonIds.includes(service.serviceId);
    if (!isSelected && comparisonIds.length >= 3) {
      setComparisonMessage({ key: 'search.results.compareLimit' });
      return;
    }
    const next = isSelected
      ? comparisonIds.filter((id) => id !== service.serviceId)
      : [...comparisonIds, service.serviceId];
    setComparisonIds(next);
    setComparisonSelection(serializedParams, next);
    setComparisonMessage(null);
  };

  const openComparison = () => {
    if (comparisonIds.length < 2) {
      setComparisonMessage({ key: 'search.results.compareMinimum' });
      return;
    }
    navigate(`/customer/search/compare${location.search}`);
  };

  const closeServiceDetails = useCallback(() => {
    setSelectedService(null);
    window.requestAnimationFrame(() => serviceDetailTriggerRef.current?.focus());
  }, []);

  const query = searchParams.get('q')?.trim() ?? '';
  const { lat, lng } = searchQueryFromParams(searchParams);
  const hasCoordinates = lat !== undefined && lng !== undefined;
  const selectedSearchLocation = searchLocationFromParams(searchParams);
  const locationLabel = selectedSearchLocation?.label || (hasCoordinates ? t('search.common.selectedLocation') : '');
  const sort = searchQueryFromParams(searchParams).sort ?? 'newest';
  const pagination = response?.pagination ?? null;
  const results = response?.results ?? [];

  return <><main className="search-results-page">
    <div className="search-results-shell">
      <div className="search-results-breadcrumb"><Link to={`/customer/search${serializedParams ? `?${serializedParams}` : ''}`}>{t('search.results.backHome')}</Link></div>

      <section className="search-results-toolbar" aria-label={t('search.results.toolbarLabel')}>
        <form onSubmit={submitSearch} noValidate>
          <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></svg>
          <label className="search-results-query" htmlFor="results-search-query">
            <span>{t('search.results.queryLabel')}</span>
            <input id="results-search-query" value={queryInput} onChange={(event) => { setQueryInput(event.target.value); setQueryError(''); }} placeholder={t('search.results.queryPlaceholder')} maxLength={200} aria-invalid={Boolean(queryError)} />
          </label>
          {locationLabel ? <div className="search-results-location"><span>{t('search.results.near')}</span><strong>{locationLabel}</strong></div> : null}
          <button type="submit">{t('search.common.search')}</button>
        </form>
        {queryError ? <p className="search-error" role="alert">{queryError}</p> : null}
      </section>

      <div className="search-results-main" ref={resultsTopRef}>
        <header className="search-results-summary">
          <div>
            <p className="search-eyebrow">{t('search.results.eyebrow')}</p>
            <h1>{query ? t('search.results.resultsFor', { query }) : t('search.results.availableServices')}</h1>
          </div>
          {status === 'success' && pagination ? <p><strong>{pagination.total}</strong> {t('search.results.servicesFound', { count: pagination.total })}</p> : null}
        </header>

        <SearchActiveFilters params={searchParams} categories={categories}  hasCoordinates={hasCoordinates} onChange={changeFilters} onClear={clearFilters} />

        <div className="search-results-layout">
          <SearchFiltersSidebar
            params={searchParams}
            categories={categories}
            categoriesStatus={categoriesStatus}
            location={selectedSearchLocation}
            hasCoordinates={hasCoordinates}
            onLocationChange={changeLocation}
            onChange={changeFilters}
            onClear={clearFilters}
          />

          <section className="search-results-content" aria-label={t('search.results.resultsLabel')}>
            <div className="search-results-controls">
              <label className="search-sort" htmlFor="search-sort-select"><span>{t('search.results.sortBy')}</span>
                <select id="search-sort-select" value={sort} onChange={(event) => changeFilters({ sort: event.target.value === 'newest' ? null : event.target.value })}>
                  <option value="newest">{t('search.results.sortNewest')}</option>
                  <option value="price_asc">{t('search.results.sortPriceAsc')}</option>
                  <option value="price_desc">{t('search.results.sortPriceDesc')}</option>
                  <option value="rating_desc">{t('search.results.sortRating')}</option>
                  <option value="distance_asc" disabled={!hasCoordinates}>{t('search.results.sortDistance')}</option>
                </select>
              </label>

            </div>
            <section ref={comparisonBarRef} className="search-selection-bar" aria-label={t('search.comparison.title')}>
              <div className="search-selection-summary">
                <strong className="search-selection-count" aria-live="polite">{t('search.selection.count', { selected: comparisonIds.length })}</strong>
                <div className="search-selection-actions">
                  {comparisonIds.length > 0 ? <button className="search-selection-clear" type="button" onClick={() => setComparisonSelection(serializedParams, [])}>{t('search.selection.clear')}</button> : null}
                  <button type="button" className="search-selection-start" disabled={comparisonIds.length < 2} onClick={openComparison}>{t('search.selection.start')}</button>
                </div>
              </div>
              {comparisonIds.length < 2 ? <p className="search-selection-hint">{t('search.selection.hint')}</p> : null}
              {comparisonIds.length > 0 ? <div className="search-selection-items">
                {selectedComparisonServices().map(service => (
                  <article className="search-selection-item" key={service.serviceId} title={[service.title, service.businessName].filter(Boolean).join(' — ')}>
                    <div className="search-selection-copy">
                      <strong className="search-selection-title" title={service.title}>{service.title}</strong>
                      {service.businessName ? <span className="search-selection-business" title={service.businessName}>{service.businessName}</span> : null}
                    </div>
                    <button className="search-selection-remove" type="button" aria-label={t('search.selection.removeLabel', { title: `${service.title} — ${service.businessName}` })} onClick={() => setComparisonSelection(serializedParams, comparisonIds.filter(id => id !== service.serviceId))}><span aria-hidden="true">×</span></button>
                  </article>
                ))}
              </div> : null}
            </section>
            {comparisonMessage ? <p className="search-error" role="status">{userMessageText(comparisonMessage)}</p> : null}

            {status === 'loading' ? <SearchResultsSkeleton /> : null}
            {status === 'error' ? <SearchErrorState onRetry={() => setRetryCount((count) => count + 1)} /> : null}
            {status === 'success' && results.length === 0 ? <SearchEmptyState onClear={clearFilters} searchParams={searchParams} /> : null}
            {status === 'success' && results.length > 0 ? <div className="search-results-list">
              {results.map((result) => <SearchResultCard result={result} onViewDetails={openServiceDetails} onToggleCompare={toggleComparison} compared={comparisonIds.includes(result.serviceId)} compareDisabled={comparisonIds.length >= 3} key={result.serviceId} />)}
            </div> : null}

            {status === 'success' && pagination && pagination.totalPages > 1 ? <nav className="search-pagination" aria-label={t('search.results.paginationLabel')}>
              <button type="button" onClick={() => changePage(pagination.page - 1)} disabled={pagination.page <= 1}>{t('search.results.previous')}</button>
              <span>{t('search.results.page')} <strong>{pagination.page}</strong> {t('search.results.ofTotal', { total: pagination.totalPages })}</span>
              <button type="button" onClick={() => changePage(pagination.page + 1)} disabled={pagination.page >= pagination.totalPages}>{t('search.results.next')}</button>
            </nav> : null}
          </section>
        </div>
      </div>
    </div>
  </main>
    {selectedService ? <ServiceDetailModal key={`${selectedService.serviceId}-${selectedServiceStep}`} initialStep={selectedServiceStep} service={selectedService} locations={bookingLocations} locationsStatus={locationsStatus} onClose={closeServiceDetails} /> : null}
  </>;
}
