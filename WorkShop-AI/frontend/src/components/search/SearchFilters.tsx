import { useEffect, useState, type FormEvent } from 'react';
import type { Category, Location } from '../../types/api';
import { formatLocationLabel } from '../../utils/location';

export type SearchFilterUpdates = Record<string, string | null>;

interface SearchFiltersProps {
  params: URLSearchParams;
  categories: Category[];
  categoriesStatus: 'loading' | 'success' | 'error';
  locations: Location[];
  locationsStatus: 'loading' | 'success' | 'error';
  hasCoordinates: boolean;
  onLocationChange: (locationId: string) => void;
  onChange: (updates: SearchFilterUpdates) => void;
  onClear: () => void;
}

function localIsoDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function priceInputValue(value: string | null) {
  if (!value) return '';
  const minor = Number(value);
  return Number.isFinite(minor) ? String(minor / 100) : '';
}

function priceToMinor(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return undefined;
  const major = Number(trimmed);
  return Number.isFinite(major) ? Math.round(major * 100) : undefined;
}

export function SearchFiltersSidebar({
  params,
  categories,
  categoriesStatus,
  locations,
  locationsStatus,
  hasCoordinates,
  onLocationChange,
  onChange,
  onClear,
}: SearchFiltersProps) {
  const serializedParams = params.toString();
  const [minPrice, setMinPrice] = useState(() => priceInputValue(params.get('minPrice')));
  const [maxPrice, setMaxPrice] = useState(() => priceInputValue(params.get('maxPrice')));
  const [priceError, setPriceError] = useState('');
  const availableOn = params.get('availableOn') ?? '';
  const availableTime = availableOn ? params.get('availableTime') ?? '' : '';

  useEffect(() => {
    const current = new URLSearchParams(serializedParams);
    setMinPrice(priceInputValue(current.get('minPrice')));
    setMaxPrice(priceInputValue(current.get('maxPrice')));
    setPriceError('');
  }, [serializedParams]);

  const applyPrice = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const minMinor = priceToMinor(minPrice);
    const maxMinor = priceToMinor(maxPrice);

    if (minMinor === undefined || maxMinor === undefined) {
      setPriceError('Use non-negative amounts with up to two decimal places.');
      return;
    }
    if (minMinor !== null && maxMinor !== null && maxMinor < minMinor) {
      setPriceError('Maximum price must be greater than or equal to minimum price.');
      return;
    }

    setPriceError('');
    onChange({
      minPrice: minMinor === null ? null : String(minMinor),
      maxPrice: maxMinor === null ? null : String(maxMinor),
    });
  };

  return <aside className="search-filter-sidebar" aria-label="Search filters">
    <div className="search-filter-header">
      <div><p className="search-eyebrow">Refine results</p><h2>Filters</h2></div>
      <button className="search-filter-clear" type="button" onClick={onClear}>Clear all</button>
    </div>

    <fieldset className="search-filter-section">
      <legend className="search-filter-title">Category</legend>
      <label className="search-filter-option">
        <input type="radio" name="search-category" checked={!params.get('categoryId')} onChange={() => onChange({ categoryId: null, category: null })} />
        <span>All categories</span>
      </label>
      {categories.map((category) => <label className="search-filter-option" key={category.id}>
        <input type="radio" name="search-category" checked={params.get('categoryId') === category.id} onChange={() => onChange({ categoryId: category.id, category: null })} />
        <span>{category.name}</span>
      </label>)}
      {categoriesStatus === 'loading' ? <p className="search-filter-note">Loading categories…</p> : null}
      {categoriesStatus === 'error' ? <p className="search-filter-note search-filter-note--error">Categories are temporarily unavailable.</p> : null}
    </fieldset>

    <fieldset className="search-filter-section search-filter-location">
      <legend className="search-filter-title">Location</legend>
      <label className="search-filter-select-label" htmlFor="search-location">Service area</label>
      <select
        id="search-location"
        value={params.get('locationId') ?? ''}
        disabled={locationsStatus === 'loading' || locationsStatus === 'error' || locations.length === 0}
        onChange={(event) => onLocationChange(event.target.value)}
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
      {locationsStatus === 'error' ? <p className="search-filter-note search-filter-note--error">Unable to load locations. Other filters remain available.</p> : null}
      {locationsStatus === 'success' && locations.length === 0 ? <p className="search-filter-note">No locations available.</p> : null}
    </fieldset>

    <fieldset className="search-filter-section search-filter-distance" disabled={!hasCoordinates}>
      <legend className="search-filter-title">Distance</legend>
      <label className="search-filter-select-label" htmlFor="search-radius">Search radius</label>
      <select id="search-radius" value={hasCoordinates ? params.get('radiusKm') ?? '' : ''} onChange={(event) => onChange({ radiusKm: event.target.value || null })}>
        <option value="">Any distance</option>
        <option value="5">Within 5 km</option>
        <option value="10">Within 10 km</option>
        <option value="20">Within 20 km</option>
        <option value="50">Within 50 km</option>
      </select>
      {!hasCoordinates ? <p className="search-filter-note">Choose a location to filter by distance.</p> : null}
    </fieldset>

    <form className="search-filter-section search-filter-price" onSubmit={applyPrice} noValidate>
      <h3 className="search-filter-title">Price (₺)</h3>
      <div className="search-filter-price-fields">
        <label htmlFor="search-min-price"><span>Min price</span><input id="search-min-price" inputMode="decimal" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} placeholder="0" /></label>
        <span aria-hidden="true">–</span>
        <label htmlFor="search-max-price"><span>Max price</span><input id="search-max-price" inputMode="decimal" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} placeholder="Any" /></label>
      </div>
      <p className="search-filter-note">Enter standard currency amounts, for example 50.00.</p>
      {priceError ? <p className="search-filter-validation" role="alert">{priceError}</p> : null}
      <button className="search-filter-price-apply" type="submit">Apply price</button>
    </form>

    <fieldset className="search-filter-section">
      <legend className="search-filter-title">Rating</legend>
      {[['', 'Any rating'], ['4.5', '4.5+'], ['4', '4.0+'], ['3', '3.0+']].map(([value, label]) => <label className="search-filter-option" key={label}>
        <input type="radio" name="search-rating" checked={(params.get('minRating') ?? '') === value} onChange={() => onChange({ minRating: value || null })} />
        <span>{label}</span>
      </label>)}
    </fieldset>

    <fieldset className="search-filter-section search-filter-availability">
      <legend className="search-filter-title">Availability</legend>
      <div className="search-filter-date-presets" aria-label="Date options">
        <button type="button" className={!availableOn ? 'search-filter-preset--active' : ''} onClick={() => onChange({ availableOn: null, availableTime: null })}>Any date</button>
        <button type="button" className={availableOn === localIsoDate() ? 'search-filter-preset--active' : ''} onClick={() => onChange({ availableOn: localIsoDate() })}>Today</button>
        <button type="button" className={availableOn === localIsoDate(1) ? 'search-filter-preset--active' : ''} onClick={() => onChange({ availableOn: localIsoDate(1) })}>Tomorrow</button>
      </div>
      <label className="search-filter-select-label" htmlFor="search-available-date">Specific date</label>
      <input id="search-available-date" type="date" value={availableOn} min={localIsoDate()} onChange={(event) => onChange({ availableOn: event.target.value || null, ...(event.target.value ? {} : { availableTime: null }) })} />
      <label className="search-filter-select-label" htmlFor="search-available-time">Time of day</label>
      <select id="search-available-time" value={availableTime} disabled={!availableOn} onChange={(event) => onChange({ availableTime: event.target.value || null })}>
        <option value="">Any time</option>
        <option value="09:00">Morning</option>
        <option value="14:00">Afternoon</option>
        <option value="18:00">Evening</option>
      </select>
      {!availableOn ? <p className="search-filter-note">Choose a date before selecting a time.</p> : null}
    </fieldset>

    <fieldset className="search-filter-section search-filter-verification">
      <legend className="search-filter-title">Provider status</legend>
      <label className="search-filter-option">
        <input type="checkbox" checked={params.get('verificationStatus') === 'verified'} onChange={(event) => onChange({ verificationStatus: event.target.checked ? 'verified' : null })} />
        <span>Verified providers only</span>
      </label>
    </fieldset>
  </aside>;
}

interface ActiveFiltersProps {
  params: URLSearchParams;
  categories: Category[];
  locations: Location[];
  hasCoordinates: boolean;
  onChange: (updates: SearchFilterUpdates) => void;
  onClear: () => void;
}

export function SearchActiveFilters({ params, categories, locations, hasCoordinates, onChange, onClear }: ActiveFiltersProps) {
  const filters: Array<{ key: string; label: string; updates: SearchFilterUpdates }> = [];
  const categoryId = params.get('categoryId');
  const minPrice = params.get('minPrice');
  const maxPrice = params.get('maxPrice');
  const minRating = params.get('minRating');
  const availableOn = params.get('availableOn');
  const availableTime = availableOn ? params.get('availableTime') : null;
  const locationId = params.get('locationId');
  const selectedLocation = locations.find((location) => location.id === locationId);
  const locationLabel = params.get('location') || (selectedLocation ? formatLocationLabel(selectedLocation) : hasCoordinates ? 'Selected location' : '');

  if (categoryId) filters.push({ key: 'category', label: categories.find((category) => category.id === categoryId)?.name ?? 'Selected category', updates: { categoryId: null } });
  if (hasCoordinates && locationLabel) filters.push({
    key: 'location',
    label: locationLabel,
    updates: {
      locationId: null,
      location: null,
      lat: null,
      lng: null,
      radiusKm: null,
      ...(params.get('sort') === 'distance_asc' ? { sort: null } : {}),
    },
  });
  if (hasCoordinates && params.get('radiusKm')) filters.push({ key: 'radius', label: `Within ${params.get('radiusKm')} km`, updates: { radiusKm: null } });
  if (minPrice || maxPrice) {
    const range = minPrice && maxPrice ? `Price ${Number(minPrice) / 100}–${Number(maxPrice) / 100}` : minPrice ? `Price from ${Number(minPrice) / 100}` : `Price up to ${Number(maxPrice) / 100}`;
    filters.push({ key: 'price', label: range, updates: { minPrice: null, maxPrice: null } });
  }
  if (minRating) filters.push({ key: 'rating', label: `${minRating}+ stars`, updates: { minRating: null } });
  if (availableOn) filters.push({ key: 'availability', label: `${availableOn}${availableTime ? ` · ${availableTime}` : ''}`, updates: { availableOn: null, availableTime: null } });
  if (params.get('verificationStatus') === 'verified') filters.push({ key: 'verified', label: 'Verified', updates: { verificationStatus: null } });

  if (filters.length === 0) return null;

  return <div className="search-active-filters" aria-label="Active filters">
    <div className="search-filter-chip-list">
      {filters.map((filter) => <button className="search-filter-chip" type="button" key={filter.key} onClick={() => onChange(filter.updates)} aria-label={`Remove ${filter.label} filter`}>
        {filter.label}<span aria-hidden="true">×</span>
      </button>)}
    </div>
    <button className="search-filter-clear" type="button" onClick={onClear}>Clear all</button>
  </div>;
}
