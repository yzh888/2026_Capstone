import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import '../search.css';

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
  'Washing machine repair near me',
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
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => searchParams.get('q') ?? '');
  const [selectedCategory, setSelectedCategory] = useState(() => searchParams.get('category') ?? '');
  const [location, setLocation] = useState(() => searchParams.get('location') ?? 'Sydney CBD');
  const [radiusKm, setRadiusKm] = useState(() => searchParams.get('radiusKm') ?? '10');
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const updateQuery = (value: string) => {
    setQuery(value);
    setSelectedCategory('');
    setError('');
    setSubmitted(false);
  };

  const chooseCategory = (category: (typeof categories)[number]) => {
    setSelectedCategory(category.slug);
    setQuery(category.name);
    setError('');
    setSubmitted(false);
  };

  const choosePrompt = (prompt: string) => {
    setQuery(prompt);
    setSelectedCategory('');
    setError('');
    setSubmitted(false);
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedQuery = query.trim();

    if (!trimmedQuery) {
      setError('Enter a service or describe what you need.');
      setSubmitted(false);
      return;
    }

    const nextParams: Record<string, string> = {
      q: trimmedQuery,
      location,
      radiusKm,
    };
    if (selectedCategory) nextParams.category = selectedCategory;

    setSearchParams(nextParams);
    setError('');
    setSubmitted(true);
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
              <select value={location} onChange={(event) => { setLocation(event.target.value); setSubmitted(false); }}>
                <option value="Sydney CBD">Sydney CBD</option>
                <option value="Current location">Current location</option>
              </select>
            </label>
            <label className="search-location-field">
              <span>Search radius</span>
              <select value={radiusKm} onChange={(event) => { setRadiusKm(event.target.value); setSubmitted(false); }}>
                <option value="5">Within 5 km</option>
                <option value="10">Within 10 km</option>
                <option value="25">Within 25 km</option>
                <option value="50">Within 50 km</option>
              </select>
            </label>
          </div>
        </form>

        {submitted ? <p className="search-submit-note" role="status">Search details updated.</p> : null}
        {/* Future AI interpretation summary mounts here without changing the search form structure. */}
      </section>

      <section className="search-section" aria-labelledby="popular-categories-title">
        <div className="search-section-heading">
          <div><p className="search-eyebrow">Browse services</p><h2 id="popular-categories-title">Popular categories</h2></div>
          <p>Choose a category to add it to your search.</p>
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
