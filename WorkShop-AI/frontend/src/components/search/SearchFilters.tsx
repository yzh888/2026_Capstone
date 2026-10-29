import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Category, SearchLocation } from '../../types/api';
import { LocationAutocomplete } from './LocationAutocomplete';
import { categoryLabel } from '../../utils/category';
import { userMessageText, type UserMessage } from '../../utils/errors';
import { formatMinorCurrency } from '../../utils/currency';
import { SUPPORTED_CURRENCIES, parseSupportedCurrency, regionCurrency } from '../../utils/currencies';
import { currencyFractionDigits, majorToMinorUnits } from '../../utils/quoteRequest';

export type SearchFilterUpdates = Record<string, string | null>;

interface SearchFiltersProps {
  params: URLSearchParams;
  categories: Category[];
  categoriesStatus: 'loading' | 'success' | 'error';
  location: SearchLocation | null;
  hasCoordinates: boolean;
  onLocationChange(location: SearchLocation | null): void;
  onChange(updates: SearchFilterUpdates): void;
  onClear(): void;
}

function localIsoDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Price filters only compare amounts in one currency. Without an explicit
// choice in the URL, that is the currency of the user's region.
function selectedCurrency(params: URLSearchParams) {
  return parseSupportedCurrency(params.get('currency')) ?? regionCurrency();
}

function currencyDigits(currency: string) {
  return currencyFractionDigits(currency) ?? 2;
}

function priceInputValue(value: string | null, currency: string) {
  if (!value) return '';
  const minor = Number(value);
  return Number.isFinite(minor) ? String(minor / 10 ** currencyDigits(currency)) : '';
}

/** null for an empty field, undefined for an amount the currency cannot represent. */
function priceToMinor(value: string, currency: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return majorToMinorUnits(trimmed, currencyDigits(currency)) ?? undefined;
}

export function SearchFiltersSidebar({
  params,
  categories,
  categoriesStatus,
  location,
  hasCoordinates,
  onLocationChange,
  onChange,
  onClear,
}: SearchFiltersProps) {
  const { t } = useTranslation();
  const serializedParams = params.toString();
  const [currency, setCurrency] = useState<string>(() => selectedCurrency(params));
  const [minPrice, setMinPrice] = useState(() => priceInputValue(params.get('minPrice'), selectedCurrency(params)));
  const [maxPrice, setMaxPrice] = useState(() => priceInputValue(params.get('maxPrice'), selectedCurrency(params)));
  const [priceError, setPriceError] = useState<UserMessage | null>(null);
  const availableOn = params.get('availableOn') ?? '';
  const availableTime = availableOn ? params.get('availableTime') ?? '' : '';

  useEffect(() => {
    const current = new URLSearchParams(serializedParams);
    const currentCurrency = selectedCurrency(current);
    setCurrency(currentCurrency);
    setMinPrice(priceInputValue(current.get('minPrice'), currentCurrency));
    setMaxPrice(priceInputValue(current.get('maxPrice'), currentCurrency));
    setPriceError(null);
  }, [serializedParams]);

  const applyPrice = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const minMinor = priceToMinor(minPrice, currency);
    const maxMinor = priceToMinor(maxPrice, currency);

    if (minMinor === undefined || maxMinor === undefined) {
      setPriceError({ key: 'search.filters.priceInvalid' });
      return;
    }
    if (minMinor !== null && maxMinor !== null && maxMinor < minMinor) {
      setPriceError({ key: 'search.filters.priceOrder' });
      return;
    }

    setPriceError(null);
    onChange({
      minPrice: minMinor === null ? null : String(minMinor),
      maxPrice: maxMinor === null ? null : String(maxMinor),
      currency,
    });
  };

  return <aside className="search-filter-sidebar" aria-label={t('search.filters.label')}>
    <div className="search-filter-header">
      <div><p className="search-eyebrow">{t('search.filters.eyebrow')}</p><h2>{t('search.filters.title')}</h2></div>
      <button className="search-filter-clear" type="button" onClick={onClear}>{t('search.filters.clearAll')}</button>
    </div>

    <fieldset className="search-filter-section">
      <legend className="search-filter-title">{t('search.filters.category')}</legend>
      <label className="search-filter-option">
        <input type="radio" name="search-category" checked={!params.get('categoryId')} onChange={() => onChange({ categoryId: null, category: null })} />
        <span>{t('search.filters.allCategories')}</span>
      </label>
      {categories.map((category) => <label className="search-filter-option" key={category.id}>
        <input type="radio" name="search-category" checked={params.get('categoryId') === category.id} onChange={() => onChange({ categoryId: category.id, category: null })} />
        <span>{categoryLabel(category.name, category.slug)}</span>
      </label>)}
      {categoriesStatus === 'loading' ? <p className="search-filter-note">{t('search.filters.loadingCategories')}</p> : null}
      {categoriesStatus === 'error' ? <p className="search-filter-note search-filter-note--error">{t('search.filters.categoriesError')}</p> : null}
    </fieldset>

    <fieldset className="search-filter-section search-filter-location">
      <legend className="search-filter-title">
        {t('search.common.location')}
      </legend>
      <label className="search-filter-select-label" htmlFor="results-search-location">
        {t('search.filters.serviceArea')}
      </label>
      <LocationAutocomplete preserveInputOnInvalidate id="results-search-location" ariaLabel={t('search.filters.locationAria')} value={location} onChange={onLocationChange}/>
    </fieldset>

    <fieldset className="search-filter-section search-filter-distance" disabled={!hasCoordinates}>
      <legend className="search-filter-title">{t('search.filters.distance')}</legend>
      <label className="search-filter-select-label" htmlFor="search-radius">{t('search.common.searchRadius')}</label>
      <select id="search-radius" value={hasCoordinates ? params.get('radiusKm') ?? '' : ''} onChange={(event) => onChange({ radiusKm: event.target.value || null })}>
        <option value="">{t('search.filters.anyDistance')}</option>
        <option value="5">{t('search.common.withinKm', { km: 5 })}</option>
        <option value="10">{t('search.common.withinKm', { km: 10 })}</option>
        <option value="20">{t('search.common.withinKm', { km: 20 })}</option>
        <option value="50">{t('search.common.withinKm', { km: 50 })}</option>
      </select>
      {!hasCoordinates ? <p className="search-filter-note">{t('search.filters.distanceHint')}</p> : null}
    </fieldset>

    <form className="search-filter-section search-filter-price" onSubmit={applyPrice} noValidate>
      <h3 className="search-filter-title">{t('search.filters.price')}</h3>
      <label className="search-filter-select-label" htmlFor="search-price-currency">{t('search.filters.currency')}</label>
      <select id="search-price-currency" value={currency} onChange={(event) => setCurrency(event.target.value)}>
        {SUPPORTED_CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
      </select>
      <div className="search-filter-price-fields">
        <label htmlFor="search-min-price"><span>{t('search.filters.minPrice')}</span><input id="search-min-price" inputMode="decimal" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} placeholder="0" /></label>
        <span aria-hidden="true">–</span>
        <label htmlFor="search-max-price"><span>{t('search.filters.maxPrice')}</span><input id="search-max-price" inputMode="decimal" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} placeholder={t('search.filters.maxPlaceholder')} /></label>
      </div>
      <p className="search-filter-note">{t('search.filters.priceHint')}</p>
      {priceError ? <p className="search-filter-validation" role="alert">{userMessageText(priceError)}</p> : null}
      <button className="search-filter-price-apply" type="submit">{t('search.filters.applyPrice')}</button>
    </form>

    <fieldset className="search-filter-section">
      <legend className="search-filter-title">{t('search.filters.rating')}</legend>
      {[['', t('search.filters.anyRating')], ['4.5', '4.5+'], ['4', '4.0+'], ['3', '3.0+']].map(([value, label]) => <label className="search-filter-option" key={value || 'any'}>
        <input type="radio" name="search-rating" checked={(params.get('minRating') ?? '') === value} onChange={() => onChange({ minRating: value || null })} />
        <span>{label}</span>
      </label>)}
    </fieldset>

    <fieldset className="search-filter-section search-filter-availability">
      <legend className="search-filter-title">{t('search.filters.availability')}</legend>
      <div className="search-filter-date-presets" aria-label={t('search.filters.dateOptions')}>
        <button type="button" className={!availableOn ? 'search-filter-preset--active' : ''} onClick={() => onChange({ availableOn: null, availableTime: null })}>{t('search.filters.anyDate')}</button>
        <button type="button" className={availableOn === localIsoDate() ? 'search-filter-preset--active' : ''} onClick={() => onChange({ availableOn: localIsoDate() })}>{t('search.filters.today')}</button>
        <button type="button" className={availableOn === localIsoDate(1) ? 'search-filter-preset--active' : ''} onClick={() => onChange({ availableOn: localIsoDate(1) })}>{t('search.filters.tomorrow')}</button>
      </div>
      <label className="search-filter-select-label" htmlFor="search-available-date">{t('search.filters.specificDate')}</label>
      <input id="search-available-date" type="date" value={availableOn} min={localIsoDate()} onChange={(event) => onChange({ availableOn: event.target.value || null, ...(event.target.value ? {} : { availableTime: null }) })} />
      <label className="search-filter-select-label" htmlFor="search-available-time">{t('search.filters.timeOfDay')}</label>
      <select id="search-available-time" value={availableTime} disabled={!availableOn} onChange={(event) => onChange({ availableTime: event.target.value || null })}>
        <option value="">{t('search.filters.anyTime')}</option>
        <option value="09:00">{t('search.filters.morning')}</option>
        <option value="14:00">{t('search.filters.afternoon')}</option>
        <option value="18:00">{t('search.filters.evening')}</option>
      </select>
      {!availableOn ? <p className="search-filter-note">{t('search.filters.timeHint')}</p> : null}
    </fieldset>

    <fieldset className="search-filter-section search-filter-verification">
      <legend className="search-filter-title">{t('search.filters.providerStatus')}</legend>
      <label className="search-filter-option">
        <input type="checkbox" checked={params.get('verificationStatus') === 'verified'} onChange={(event) => onChange({ verificationStatus: event.target.checked ? 'verified' : null })} />
        <span>{t('search.filters.verifiedOnly')}</span>
      </label>
    </fieldset>
  </aside>;
}

interface ActiveFiltersProps {
  params: URLSearchParams;
  categories: Category[];
  hasCoordinates: boolean;
  onChange(
    updates: SearchFilterUpdates,
  ): void;
  onClear(): void;
}

export function SearchActiveFilters({ params, categories, hasCoordinates, onChange, onClear }: ActiveFiltersProps) {
  const { t } = useTranslation();
  const filters: Array<{ key: string; label: string; updates: SearchFilterUpdates }> = [];
  const categoryId = params.get('categoryId');
  const minPrice = params.get('minPrice');
  const maxPrice = params.get('maxPrice');
  const priceCurrency = selectedCurrency(params);
  const priceLabel = (minor: string) => formatMinorCurrency(Number(minor), priceCurrency);
  const minRating = params.get('minRating');
  const availableOn = params.get('availableOn');
  const availableTime = availableOn ? params.get('availableTime') : null;
  const locationLabel =params.get('location') || (hasCoordinates ? t('search.common.selectedLocation') : '');

  if (categoryId) {
    const category = categories.find((item) => item.id === categoryId);
    filters.push({ key: 'category', label: category ? categoryLabel(category.name, category.slug) : t('search.activeFilters.selectedCategory'), updates: { categoryId: null } });
  }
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
  if (hasCoordinates && params.get('radiusKm')) filters.push({ key: 'radius', label: t('search.common.withinKm', { km: params.get('radiusKm') }), updates: { radiusKm: null } });
  if (minPrice || maxPrice) {
    const range = minPrice && maxPrice
      ? t('search.activeFilters.priceRange', { min: priceLabel(minPrice), max: priceLabel(maxPrice) })
      : minPrice ? t('search.activeFilters.priceFrom', { min: priceLabel(minPrice) }) : t('search.activeFilters.priceUpTo', { max: priceLabel(maxPrice!) });
    filters.push({ key: 'price', label: range, updates: { minPrice: null, maxPrice: null } });
  }
  if (minRating) filters.push({ key: 'rating', label: t('search.activeFilters.ratingStars', { rating: minRating }), updates: { minRating: null } });
  if (availableOn) filters.push({ key: 'availability', label: `${availableOn}${availableTime ? ` · ${availableTime}` : ''}`, updates: { availableOn: null, availableTime: null } });
  if (params.get('verificationStatus') === 'verified') filters.push({ key: 'verified', label: t('search.common.verified'), updates: { verificationStatus: null } });

  if (filters.length === 0) return null;

  return <div className="search-active-filters" aria-label={t('search.activeFilters.label')}>
    <div className="search-filter-chip-list">
      {filters.map((filter) => <button className="search-filter-chip" type="button" key={filter.key} onClick={() => onChange(filter.updates)} aria-label={t('search.activeFilters.remove', { label: filter.label })}>
        {filter.label}<span aria-hidden="true">×</span>
      </button>)}
    </div>
    <button className="search-filter-clear" type="button" onClick={onClear}>{t('search.filters.clearAll')}</button>
  </div>;
}
