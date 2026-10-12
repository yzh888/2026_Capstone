import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { formatMinorCurrency } from '../utils/currency';
import {
  comparisonScroll,
  selectedComparisonServices,
  setComparisonScroll,
  setComparisonSelection,
} from '../utils/searchComparison';

function provided(value: string | number | null | undefined) {
  return value === null || value === undefined || value === '' ? 'Not provided' : String(value);
}

function matchedArea(service: ReturnType<typeof selectedComparisonServices>[number]) {
  const location = service.matchedLocation;
  if (!location) return 'No distance information provided';
  return [location.district, location.city].filter(Boolean).join(', ') || 'Not provided';
}

export function ServiceComparisonPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const contextKey = location.search.replace(/^\?/, '');
  const [selectionRevision, setSelectionRevision] = useState(0);
  const services = useMemo(
    () => selectedComparisonServices(contextKey),
    [contextKey, selectionRevision],
  );

  useEffect(() => {
    window.scrollTo(0, comparisonScroll(contextKey));
    return () => setComparisonScroll(contextKey, window.scrollY);
  }, [contextKey]);

  const searchPath = `/customer/search/results${location.search}`;
  const remove = (serviceId: string) => {
    setComparisonSelection(
      contextKey,
      services.filter((service) => service.serviceId !== serviceId).map((service) => service.serviceId),
    );
    setSelectionRevision((revision) => revision + 1);
  };

  if (services.length < 2) {
    return <main className="comparison-page"><section className="comparison-empty"><h1>Choose at least 2 services to compare</h1><p>Your comparison is based only on the current search results.</p><Link className="primary-action" to={searchPath}>Back to search results</Link></section></main>;
  }

  const rows: { label: string; value: (service: typeof services[number]) => string }[] = [
    { label: 'Provider', value: (service) => provided(service.businessName) },
    { label: 'Service', value: (service) => provided(service.title) },
    { label: 'Category', value: (service) => provided(service.categoryName) },
    { label: 'Listed price', value: (service) => formatMinorCurrency(service.priceMinor, service.currency) },
    { label: 'Description', value: (service) => provided(service.description) },
    { label: 'Rating', value: (service) => service.ratingCount > 0 ? `${service.ratingAverage.toFixed(1)} / 5 (${service.ratingCount})` : 'Not provided' },
    { label: 'Verification', value: (service) => service.verificationStatus === 'verified' ? 'Verified' : provided(service.verificationStatus) },
    { label: 'Distance', value: (service) => service.distanceKm === null ? 'Not calculated by location' : `${service.distanceKm.toFixed(1)} km` },
    { label: 'Matched area', value: matchedArea },
  ];

  return <main className="comparison-page"><div className="comparison-shell">
    <header className="comparison-header">
      <div><p className="search-eyebrow">Service comparison</p><h1>Compare services</h1><p>{services.length} of 3 services selected. Availability is confirmed only in the full service flow.</p></div>
      <div className="comparison-header-actions"><Link to={searchPath}>← Back to results</Link><button type="button" onClick={() => { setComparisonSelection(contextKey, []); navigate(searchPath); }}>Clear selection</button></div>
    </header>
    <div className="comparison-scroll"><table className="comparison-table"><thead><tr><th scope="col">Compare</th>{services.map((service) => <th key={service.serviceId} scope="col"><strong>{service.businessName || 'Not provided'}</strong><span>{service.title || 'Not provided'}</span><button type="button" onClick={() => remove(service.serviceId)}>Remove</button></th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.label}><th scope="row">{row.label}</th>{services.map((service) => <td key={service.serviceId}>{row.value(service)}</td>)}</tr>)}<tr><th scope="row">Actions</th>{services.map((service) => <td className="comparison-actions" key={service.serviceId}><Link to={searchPath} state={{ compareAction: { serviceId: service.serviceId, step: 'detail' } }}>View full details</Link><Link className="primary-action" to={searchPath} state={{ compareAction: { serviceId: service.serviceId, step: 'booking' } }}>Choose this service</Link></td>)}</tr></tbody></table></div>
  </div></main>;
}
