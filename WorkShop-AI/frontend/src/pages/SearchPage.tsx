import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import '../search.css';
import { categoriesApi } from '../api/categories';
import { LocationAutocomplete } from '../components/search/LocationAutocomplete';
import type { Category, SearchLocation } from '../types/api';
import { searchLocationFromParams } from '../utils/searchLocation';
import { ordinarySearchParams } from '../utils/plainSearch';
import { categoryLabel } from '../utils/category';

const popularCategories = [
  { slug: 'cleaning', name: 'Cleaning', mark: 'CL', tone: 'sage', descriptionKey: 'cleaning' },
  { slug: 'electrician', name: 'Electrician', mark: 'EL', tone: 'sky', descriptionKey: 'electrician' },
  { slug: 'plumbing', name: 'Plumbing', mark: 'PL', tone: 'blue', descriptionKey: 'plumbing' },
  { slug: 'locksmith', name: 'Locksmith', mark: 'LK', tone: 'sand', descriptionKey: 'locksmith' },
  { slug: 'air-conditioner-maintenance', name: 'Air-conditioner Maintenance', mark: 'AC', tone: 'mint', descriptionKey: 'airConditionerMaintenance' },
  { slug: 'home-appliance-repair', name: 'Home Appliance Repair', mark: 'HR', tone: 'lilac', descriptionKey: 'homeApplianceRepair' },
] as const;

const quickPrompts = [
  { labelKey: 'search.home.prompts.cleaning', query: 'House cleaning' },
  { labelKey: 'search.home.prompts.plumbing', query: 'Plumbing' },
  { labelKey: 'search.home.prompts.electrician', query: 'Electrician' },
  { labelKey: 'search.home.prompts.appliance', query: 'Appliance repair' },
] as const;

function SearchIcon() {
  return <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></svg>;
}

function LocationIcon() {
  return <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

export function SearchPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const homeParams = ordinarySearchParams(searchParams);
  homeParams.delete('availableTime');
  const serialized = homeParams.toString();
  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [selectedCategory, setSelectedCategory] = useState(searchParams.get('categoryId') ?? '');
  const [selectedLocation, setSelectedLocation] = useState<SearchLocation | null>(() => searchLocationFromParams(searchParams));
  const [radiusKm, setRadiusKm] = useState(searchParams.get('radiusKm') ?? '10');
  const [availableOn, setAvailableOn] = useState(searchParams.get('availableOn') ?? '');
  const [backendCategories, setBackendCategories] = useState<Category[]>([]);

  useEffect(() => {
    if (searchParams.toString() !== serialized) setSearchParams(new URLSearchParams(serialized), { replace: true, state: null });
    const params = new URLSearchParams(serialized);
    setQuery(params.get('q') ?? ''); setSelectedCategory(params.get('categoryId') ?? '');
    setSelectedLocation(searchLocationFromParams(params)); setRadiusKm(params.get('radiusKm') ?? '10');
    setAvailableOn(params.get('availableOn') ?? '');
  }, [serialized]);
  useEffect(() => {
    let active = true;
    categoriesApi.list().then(response => { if (active) setBackendCategories(response.categories.filter(category => category.isActive)); })
      .catch(() => { if (active) setBackendCategories([]); });
    return () => { active = false; };
  }, []);

  const resultParams = (categoryId = selectedCategory, keyword = query) => {
    const next = new URLSearchParams(serialized);
    next.set('q', keyword); next.set('categoryId', categoryId); next.set('page', '1');
    next.set('availableOn', availableOn);
    ['location', 'lat', 'lng', 'radiusKm'].forEach(key => next.delete(key));
    if (selectedLocation) {
      next.set('location', selectedLocation.label); next.set('lat', String(selectedLocation.latitude));
      next.set('lng', String(selectedLocation.longitude)); next.set('radiusKm', radiusKm);
    }
    return ordinarySearchParams(next);
  };
  const openResults = (next: URLSearchParams) => {
    // Store the submitted form in the home history entry before opening results.
    setSearchParams(next, { replace: true, state: null });
    navigate(`/customer/search/results?${next}`);
  };
  const submitSearch = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); openResults(resultParams()); };
  const chooseCategory = (category: (typeof popularCategories)[number]) => {
    const match = backendCategories.find(item => item.slug === category.slug);
    openResults(resultParams(match?.id ?? '', match ? query : query.trim() || category.name));
  };
  const choosePrompt = (prompt: string) => { setQuery(prompt); };

  return <main className="search-page">
    <div className="search-shell">
      <section className="search-hero" aria-labelledby="search-title">
        <div className="hero-aurora" aria-hidden="true"><span /><span /><span /></div>
        <div className="search-hero-copy">
          <p className="search-eyebrow">{t('search.home.eyebrow')}</p>
          <h1 id="search-title" aria-label={t('search.home.title')}>
            {t('search.home.title').split(' ').map((word, index) => (
              <span className="hero-word" aria-hidden="true" style={{ animationDelay: `${120 + index * 70}ms` }} key={`${word}-${index}`}>{word} </span>
            ))}
          </h1>
          <p>{t('search.home.intro')}</p>
        </div>
      </section>

      <section className="search-panel" aria-label={t('search.home.panelLabel')}>
        <form className="search-form" onSubmit={submitSearch} noValidate>
          <div className="search-input-row">
            <SearchIcon />
            <input id="service-search" aria-label={t('search.home.fieldLabel')} value={query} onChange={event => setQuery(event.target.value)} maxLength={200}
              onKeyDown={event => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault(); }}
              placeholder={t('search.home.placeholder')} autoComplete="off" />
            <button type="submit">{t('search.common.search')}</button>
          </div>
          <div className="search-location-row">
            <div className="search-location-field">
              <span>
                <LocationIcon />
                {t('search.common.location')}
              </span>
              <LocationAutocomplete preserveInputOnInvalidate id="home-search-location" ariaLabel={t('search.home.locationAria')} value={selectedLocation} onChange={location => { setSelectedLocation(location); if (!location) setRadiusKm('10'); }} />
            </div>
            <label className="search-location-field">
              <span>{t('search.common.searchRadius')}</span>
              <select value={radiusKm} disabled={!selectedLocation} onChange={(event) => setRadiusKm(event.target.value)}>
                <option value="5">{t('search.common.withinKm', { km: 5 })}</option>
                <option value="10">{t('search.common.withinKm', { km: 10 })}</option>
                <option value="20">{t('search.common.withinKm', { km: 20 })}</option>
                <option value="50">{t('search.common.withinKm', { km: 50 })}</option>
              </select>
            </label>
          </div>
          <details className="search-schedule">
            <summary>{t('search.home.optionalSchedule')}</summary>
            <div className="search-schedule-fields">
              <label>{t('search.filters.specificDate')}<input type="date" value={availableOn} onChange={event => setAvailableOn(event.target.value)} /></label>
            </div>
          </details>
        </form>
      </section>

      <section className="search-section" aria-labelledby="popular-categories-title">
        <div className="search-section-heading">
          <div><p className="search-eyebrow">{t('search.home.browseEyebrow')}</p>
            <h2 id="popular-categories-title">{t('search.home.categoriesTitle')}</h2>
          </div>

          <div className="search-results-breadcrumb">
            <Link to={`/customer/search/results?${resultParams()}`}>
              {t('search.home.viewAll')}
            </Link>
          </div>


        </div>

        <div className="search-category-grid">
          {popularCategories.map((category) => <button
            className={`search-category-card${selectedCategory === backendCategories.find(item => item.slug === category.slug)?.id ? ' search-category-card--selected' : ''}`}
            type="button"
            key={category.slug}
            onClick={() => chooseCategory(category)}
            aria-pressed={selectedCategory === backendCategories.find(item => item.slug === category.slug)?.id}
          >
            <span className={`search-category-visual search-category-visual--${category.tone}`} aria-hidden="true">{category.mark}</span>
            <span className="search-category-copy"><strong>{categoryLabel(category.name, category.slug)}</strong><small>{t(`search.home.categoryDescriptions.${category.descriptionKey}`)}</small></span>
            <span className="search-category-arrow" aria-hidden="true">→</span>
          </button>)}
        </div>
      </section>

      <section className="search-section search-prompt-section" aria-labelledby="quick-prompts-title">
        <div className="search-section-heading">
          <div><p className="search-eyebrow">{t('search.home.promptsEyebrow')}</p><h2 id="quick-prompts-title">{t('search.home.promptsTitle')}</h2></div>
          <p>{t('search.home.promptsIntro')}</p>
        </div>
        <div className="search-prompt-list">
          {quickPrompts.map((prompt) => <button type="button" key={prompt.labelKey} onClick={() => choosePrompt(prompt.query)}>{t(prompt.labelKey)}<span aria-hidden="true">↗</span></button>)}
        </div>
      </section>
    </div>
  </main>;
}
