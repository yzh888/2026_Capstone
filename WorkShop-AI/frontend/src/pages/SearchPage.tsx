import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import '../search.css';
import { categoriesApi } from '../api/categories';
import { LocationAutocomplete } from '../components/search/LocationAutocomplete';
import type { Category, SearchLocation } from '../types/api';
import { searchLocationFromParams } from '../utils/searchLocation';
import { categoryLabel } from '../utils/category';
import { userMessageText, type UserMessage } from '../utils/errors';

const popularCategories = [
  { slug: 'cleaning', name: 'Cleaning', mark: 'CL', tone: 'sage', descriptionKey: 'cleaning' },
  { slug: 'electrician', name: 'Electrician', mark: 'EL', tone: 'sky', descriptionKey: 'electrician' },
  { slug: 'plumbing', name: 'Plumbing', mark: 'PL', tone: 'blue', descriptionKey: 'plumbing' },
  { slug: 'locksmith', name: 'Locksmith', mark: 'LK', tone: 'sand', descriptionKey: 'locksmith' },
  { slug: 'air-conditioner-maintenance', name: 'Air-conditioner Maintenance', mark: 'AC', tone: 'mint', descriptionKey: 'airConditionerMaintenance' },
  { slug: 'home-appliance-repair', name: 'Home Appliance Repair', mark: 'HR', tone: 'lilac', descriptionKey: 'homeApplianceRepair' },
] as const;

// after AI takein need delet
const categories = popularCategories;

// The search parser only understands English, so a prompt shows a translated label
// but fills the box with its English query.
const quickPrompts = [
  { labelKey: 'search.home.prompts.plumberTomorrow', query: 'Affordable plumber tomorrow morning' },
  { labelKey: 'search.home.prompts.washingMachine', query: 'Washing machine repair' },
  { labelKey: 'search.home.prompts.electricianIstanbul', query: 'Verified electrician in Istanbul' },
  { labelKey: 'search.home.prompts.cleaningWeekend', query: 'Home cleaning this weekend' },
] as const;

function SearchIcon() {
  return <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></svg>;
}

function LocationIcon() {
  return <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

export function SearchPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [backendCategories, setBackendCategories] = useState<Category[]>([]);

  const [query, setQuery] = useState(() => searchParams.get('q') ?? '');
  const [selectedLocation, setSelectedLocation] = useState<SearchLocation | null>(() =>searchLocationFromParams(searchParams));
  const [radiusKm, setRadiusKm] = useState(() => searchParams.get('radiusKm') ?? '10');
  const [error, setError] = useState<UserMessage | null>(null);
  

  //need delete after AI build
  const [selectedCategory, setSelectedCategory] = useState(
    () => searchParams.get('category') ?? '',
  );

  const hasLocation = selectedLocation !== null;


  useEffect(() => {
    let active = true;

    categoriesApi
      .list()
      .then((response) => {
        if (!active) return;
        setBackendCategories(response.categories);
      })
      .catch((error: unknown) => {
        if (!active) return;

        console.error('Category request failed', error);
        setBackendCategories([]);
      });

    return () => { active = false; };
  }, []);


  const updateQuery = (value: string) => {
    setQuery(value);
    setError(null);
  };

  const chooseCategory = (category: (typeof popularCategories)[number]) => {
    const backendCategory = backendCategories.find(
      (item) => item.slug === category.slug,
    );

    const next = new URLSearchParams();

    next.set('q', category.name);
    next.set('page', '1');

    if (backendCategory) {
      next.set('categoryId', backendCategory.id);
    }

    navigate(`/customer/search/results?${next.toString()}`);


  };

  const choosePrompt = (prompt: string) => {
    setQuery(prompt);
    setSelectedCategory('');
    setError(null);
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedQuery = query.trim();

    if (!trimmedQuery) {
      setError({ key: 'search.home.emptyQuery' });
      return;
    }

    const nextParams: Record<string, string> = { q: trimmedQuery };
    if (selectedCategory) nextParams.category = selectedCategory;

    if (selectedLocation) {
      nextParams.location =selectedLocation.label;
      nextParams.lat = String(selectedLocation.latitude);
      nextParams.lng = String(selectedLocation.longitude);
      nextParams.radiusKm = radiusKm;
    }

    setError(null);
    navigate(`/customer/search/results?${new URLSearchParams(nextParams).toString()}`);
  };

  return <main className="search-page">
    <div className="search-shell">
      <section className="search-hero" aria-labelledby="search-title">
        <div className="search-hero-copy">
          <p className="search-eyebrow">{t('search.home.eyebrow')}</p>
          <h1 id="search-title">{t('search.home.title')}</h1>
          <p>{t('search.home.intro')}</p>
        </div>
        <div className="search-hero-note">
          <span aria-hidden="true">01</span>
          <div><strong>{t('search.home.noteTitle')}</strong><p>{t('search.home.noteBody')}</p></div>
        </div>
      </section>

      <section className="search-panel" aria-label={t('search.home.panelLabel')}>
        <form className="search-form" onSubmit={submitSearch} noValidate>
          <label className="search-field-label" htmlFor="service-search">{t('search.home.fieldLabel')}</label>
          <div className={`search-input-row${error ? ' search-input-row--error' : ''}`}>
            <SearchIcon />
            <input
              id="service-search"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder={t('search.home.placeholder')}
              autoComplete="off"
              aria-describedby={error ? 'search-error' : 'search-hint'}
              aria-invalid={Boolean(error)}
            />
            <button type="submit">{t('search.common.search')}</button>
          </div>
          <p className="search-natural-hint" id="search-hint">{t('search.home.hint')}</p>
          {error ? <p className="search-error" id="search-error" role="alert">{userMessageText(error)}</p> : null}

          <div className="search-location-row">
            <div className="search-location-field">
              <span>
                <LocationIcon />
                {t('search.common.location')}
              </span>
              <LocationAutocomplete id="home-search-location" ariaLabel={t('search.home.locationAria')} value={selectedLocation} onChange={setSelectedLocation} />
            </div>
            <label className="search-location-field">
              <span>{t('search.common.searchRadius')}</span>
              <select value={radiusKm} disabled={!hasLocation} onChange={(event) => setRadiusKm(event.target.value)}>
                <option value="5">{t('search.common.withinKm', { km: 5 })}</option>
                <option value="10">{t('search.common.withinKm', { km: 10 })}</option>
                <option value="20">{t('search.common.withinKm', { km: 20 })}</option>
                <option value="50">{t('search.common.withinKm', { km: 50 })}</option>
              </select>
            </label>
          </div>
        </form>

        {/* Future AI interpretation summary mounts here without changing the search form structure. */}
      </section>

      <section className="search-section" aria-labelledby="popular-categories-title">
        <div className="search-section-heading">
          <div><p className="search-eyebrow">{t('search.home.browseEyebrow')}</p>
            <h2 id="popular-categories-title">{t('search.home.categoriesTitle')}</h2>
          </div>

          <div className="search-results-breadcrumb">
            <Link to="/customer/search/results?page=1">
              {t('search.home.viewAll')}
            </Link>
          </div>


        </div>

        <div className="search-category-grid">
          {categories.map((category) => <button
            className={`search-category-card${selectedCategory === category.slug ? ' search-category-card--selected' : ''}`}
            type="button"
            key={category.slug}
            onClick={() => chooseCategory(category)}
            aria-pressed={selectedCategory === category.slug}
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
