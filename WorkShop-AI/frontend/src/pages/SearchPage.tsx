import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLocations } from '../hooks/useLocations';
import { formatLocationLabel } from '../utils/location';
import '../search.css';
import { categoriesApi } from '../api/categories';
import type { Category } from '../types/api';
import { nextTick } from 'process';

const popularCategories = [
  { slug: 'cleaning', name: 'Cleaning', mark: 'CL', tone: 'sage', description: 'Homes, offices and ongoing care' },
  { slug: 'electrician', name: 'Electrician', mark: 'EL', tone: 'sky', description: 'Repairs, installs and safety checks' },
  { slug: 'plumbing', name: 'Plumbing', mark: 'PL', tone: 'blue', description: 'Leaks, fixtures and urgent repairs' },
  { slug: 'locksmith', name: 'Locksmith', mark: 'LK', tone: 'sand', description: 'Locks, access and emergency help' },
  { slug: 'air-conditioner-maintenance', name: 'Air-conditioner Maintenance', mark: 'AC', tone: 'mint', description: 'Servicing, cleaning and repairs' },
  { slug: 'home-appliance-repair', name: 'Home Appliance Repair', mark: 'HR', tone: 'lilac', description: 'Everyday appliance troubleshooting' },
] as const;

// after AI takein need delet
const categories = [
  { slug: 'cleaning', name: 'Cleaning', mark: 'CL', tone: 'sage', description: 'Homes, offices and ongoing care' },
  { slug: 'electrician', name: 'Electrician', mark: 'EL', tone: 'sky', description: 'Repairs, installs and safety checks' },
  { slug: 'plumbing', name: 'Plumbing', mark: 'PL', tone: 'blue', description: 'Leaks, fixtures and urgent repairs' },
  { slug: 'locksmith', name: 'Locksmith', mark: 'LK', tone: 'sand', description: 'Locks, access and emergency help' },
  { slug: 'air-conditioner-maintenance', name: 'Air-conditioner Maintenance', mark: 'AC', tone: 'mint', description: 'Servicing, cleaning and repairs' },
  { slug: 'home-appliance-repair', name: 'Home Appliance Repair', mark: 'HR', tone: 'lilac', description: 'Everyday appliance troubleshooting' },
] as const;

const quickPrompts = [
  'Affordable plumber tomorrow morning',
  'Washing machine repair',
  'Verified electrician in Sydney CBD',
  'Home cleaning this weekend',
] as const;

function SearchIcon() {
  return <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></svg>;
}

function LocationIcon() {
  return <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

export function SearchPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { selectableLocations: locations, status: locationsStatus } = useLocations();
  const [backendCategories, setBackendCategories] = useState<Category[]>([]);

  const [query, setQuery] = useState(() => searchParams.get('q') ?? '');
  const [locationId, setLocationId] = useState(() => searchParams.get('locationId') ?? '');
  const [radiusKm, setRadiusKm] = useState(() => searchParams.get('radiusKm') ?? '10');
  const [error, setError] = useState('');
  const selectedLocation = locations.find((location) => location.id === locationId);

  //need delete after AI build
  const [selectedCategory, setSelectedCategory] = useState(
    () => searchParams.get('category') ?? '',
  );

  const hasLocation = Boolean(selectedLocation && selectedLocation.latitude !== null && selectedLocation.longitude !== null);


  useEffect(() => {
    const controller = new AbortController();

    categoriesApi
      .list(controller.signal)
      .then((response) => {
        setBackendCategories(response.categories);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;

        console.error('Category request failed', error);
        setBackendCategories([]);
      });

    return () => controller.abort();
  }, []);


  const updateQuery = (value: string) => {
    setQuery(value);
    setError('');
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

    navigate(`/search/results?${next.toString()}`);


  };

  const choosePrompt = (prompt: string) => {
    setQuery(prompt);
    setSelectedCategory('');
    setError('');
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedQuery = query.trim();

    if (!trimmedQuery) {
      setError('Enter a service or describe what you need.');
      return;
    }

    const nextParams: Record<string, string> = { q: trimmedQuery };
    if (selectedCategory) nextParams.category = selectedCategory;

    if (selectedLocation && selectedLocation.latitude !== null && selectedLocation.longitude !== null) {
      nextParams.locationId = selectedLocation.id;
      nextParams.location = formatLocationLabel(selectedLocation);
      nextParams.lat = String(selectedLocation.latitude);
      nextParams.lng = String(selectedLocation.longitude);
      nextParams.radiusKm = radiusKm;
    }

    setError('');
    navigate(`/search/results?${new URLSearchParams(nextParams).toString()}`);
  };

  return <main className="search-page">
    <div className="search-shell">
      <section className="search-hero" aria-labelledby="search-title">
        <div className="search-hero-copy">
          <p className="search-eyebrow">Local help, made simpler</p>
          <h1 id="search-title">Find the right service for the job.</h1>
          <p>Search by service or describe the problem in your own words. Start broad—you can refine the details later.</p>
        </div>
        <div className="search-hero-note">
          <span aria-hidden="true">01</span>
          <div><strong>Tell us what you need</strong><p>Workshop AI keeps discovery clear and focused on the next useful step.</p></div>
        </div>
      </section>

      <section className="search-panel" aria-label="Service search">
        <form className="search-form" onSubmit={submitSearch} noValidate>
          <label className="search-field-label" htmlFor="service-search">What can we help with?</label>
          <div className={`search-input-row${error ? ' search-input-row--error' : ''}`}>
            <SearchIcon />
            <input
              id="service-search"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder="Search for a service or describe what you need"
              autoComplete="off"
              aria-describedby={error ? 'search-error' : 'search-hint'}
              aria-invalid={Boolean(error)}
            />
            <button type="submit">Search</button>
          </div>
          <p className="search-natural-hint" id="search-hint">Try natural language, like “I need a plumber tomorrow morning”.</p>
          {error ? <p className="search-error" id="search-error" role="alert">{error}</p> : null}

          <div className="search-location-row">
            <label className="search-location-field">
              <span><LocationIcon /> Location</span>
              <select
                value={locationId}
                disabled={locationsStatus === 'loading' || locationsStatus === 'error' || locations.length === 0}
                onChange={(event) => setLocationId(event.target.value)}
              >
                <option value="">
                  {locationsStatus === 'loading'
                    ? 'Loading locations...'
                    : locationsStatus === 'error'
                      ? 'Locations unavailable'
                      : locations.length === 0
                        ? 'No locations available'
                        : 'Choose location'}
                </option>
                {locations.map((location) => <option value={location.id} key={location.id}>{formatLocationLabel(location)}</option>)}
              </select>
            </label>
            <label className="search-location-field">
              <span>Search radius</span>
              <select value={radiusKm} disabled={!hasLocation} onChange={(event) => setRadiusKm(event.target.value)}>
                <option value="5">Within 5 km</option>
                <option value="10">Within 10 km</option>
                <option value="20">Within 20 km</option>
                <option value="50">Within 50 km</option>
              </select>
            </label>
          </div>
          {locationsStatus === 'error' ? <p className="search-location-status search-location-status--error">Locations are unavailable. You can still search without a location.</p> : null}
          {locationsStatus === 'success' && locations.length === 0 ? <p className="search-location-status">No locations available. You can still search by keyword.</p> : null}
        </form>

        {/* Future AI interpretation summary mounts here without changing the search form structure. */}
      </section>

      <section className="search-section" aria-labelledby="popular-categories-title">
        <div className="search-section-heading">
          <div><p className="search-eyebrow">Browse services</p>
            <h2 id="popular-categories-title">Popular categories</h2>
          </div>

          <div className="search-results-breadcrumb">
            <Link to="/search/results?page=1">
              View all services →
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
            <span className="search-category-copy"><strong>{category.name}</strong><small>{category.description}</small></span>
            <span className="search-category-arrow" aria-hidden="true">→</span>
          </button>)}
        </div>
      </section>

      <section className="search-section search-prompt-section" aria-labelledby="quick-prompts-title">
        <div className="search-section-heading">
          <div><p className="search-eyebrow">Need a starting point?</p><h2 id="quick-prompts-title">Try a quick prompt</h2></div>
          <p>These examples fill the search field—you stay in control before submitting.</p>
        </div>
        <div className="search-prompt-list">
          {quickPrompts.map((prompt) => <button type="button" key={prompt} onClick={() => choosePrompt(prompt)}>{prompt}<span aria-hidden="true">↗</span></button>)}
        </div>
      </section>
    </div>
  </main>;
}
