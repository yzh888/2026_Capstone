import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import i18n, { formatLocale } from '../i18n';
import { categoryLabel } from '../utils/category';
import { formatMinorCurrency } from '../utils/currency';
import {
  comparisonScroll,
  subscribeComparison,
  selectedComparisonServices,
  setComparisonScroll,
  setComparisonSelection,
} from '../utils/searchComparison';

function oneDecimal(value: number) {
  return new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

function provided(value: string | number | null | undefined) {
  return value === null || value === undefined || value === '' ? i18n.t('search.comparison.notProvided') : String(value);
}

function matchedArea(service: ReturnType<typeof selectedComparisonServices>[number]) {
  const location = service.matchedLocation;
  if (!location) return i18n.t('search.comparison.noDistanceInfo');
  return [location.district, location.city].filter(Boolean).join(', ') || i18n.t('search.comparison.notProvided');
}

function verificationLabel(status: string) {
  if (status === 'verified') return i18n.t('search.common.verified');
  if (!status) return i18n.t('search.comparison.notProvided');
  return i18n.t(`search.comparison.verificationStatus.${status}`, { defaultValue: status });
}

export function ServiceComparisonPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const contextKey = location.search.replace(/^\?/, '');
  const [selectionRevision, setSelectionRevision] = useState(0);
  useEffect(() => subscribeComparison(() => setSelectionRevision(revision => revision + 1)), []);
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
    return <main className="comparison-page"><section className="comparison-empty"><h1>{t('search.comparison.emptyTitle')}</h1><p>{t('search.comparison.emptyBody')}</p>{services.length ? <button type="button" onClick={() => setComparisonSelection(contextKey, [])}>{t('search.selection.clear')}</button> : null}<Link className="primary-action" to={searchPath}>{t('search.comparison.backToSearchResults')}</Link></section></main>;
  }

  const rows: { key: string; label: string; value: (service: typeof services[number]) => string }[] = [
    { key: 'provider', label: t('search.comparison.provider'), value: (service) => provided(service.businessName) },
    { key: 'service', label: t('search.comparison.service'), value: (service) => provided(service.title) },
    { key: 'category', label: t('search.comparison.category'), value: (service) => service.categoryName ? categoryLabel(service.categoryName, service.categorySlug) : provided(service.categoryName) },
    { key: 'price', label: t('search.comparison.listedPrice'), value: (service) => formatMinorCurrency(service.priceMinor, service.currency) },
    { key: 'description', label: t('search.comparison.description'), value: (service) => provided(service.description) },
    { key: 'rating', label: t('search.comparison.rating'), value: (service) => service.ratingCount > 0 ? t('search.comparison.ratingValue', { average: oneDecimal(service.ratingAverage), total: service.ratingCount }) : t('search.comparison.notProvided') },
    { key: 'verification', label: t('search.comparison.verification'), value: (service) => verificationLabel(service.verificationStatus) },
    { key: 'distance', label: t('search.comparison.distance'), value: (service) => service.distanceKm === null ? t('search.comparison.notCalculated') : t('search.comparison.km', { distance: oneDecimal(service.distanceKm) }) },
    { key: 'area', label: t('search.comparison.matchedArea'), value: matchedArea },
  ];

  return <main className="comparison-page"><div className="comparison-shell">
    <header className="comparison-header">
      <div><p className="search-eyebrow">{t('search.comparison.eyebrow')}</p><h1>{t('search.comparison.title')}</h1><p>{t('search.comparison.summary', { selected: services.length })}</p></div>
      <div className="comparison-header-actions"><Link to={searchPath}>{t('search.comparison.backToResults')}</Link><button type="button" onClick={() => { setComparisonSelection(contextKey, []); navigate(searchPath); }}>{t('search.comparison.clearSelection')}</button></div>
    </header>
    <div className="comparison-scroll"><table className="comparison-table"><thead><tr><th scope="col">{t('search.common.compare')}</th>{services.map((service) => <th key={service.serviceId} scope="col"><strong>{service.businessName || t('search.comparison.notProvided')}</strong><span>{service.title || t('search.comparison.notProvided')}</span><button type="button" aria-label={t('search.selection.removeLabel', { title: `${service.title} — ${service.businessName}` })} onClick={() => remove(service.serviceId)}>{t('search.comparison.remove')}</button></th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.key}><th scope="row">{row.label}</th>{services.map((service) => <td key={service.serviceId}>{row.value(service)}</td>)}</tr>)}<tr><th scope="row">{t('search.comparison.actions')}</th>{services.map((service) => (
      <td key={service.serviceId}>
        <div className="comparison-actions">
          <Link to={searchPath} state={{ compareAction: { serviceId: service.serviceId, step: 'detail' } }}>{t('search.comparison.viewFullDetails')}</Link>
          <Link className="primary-action" to={searchPath} state={{ compareAction: { serviceId: service.serviceId, step: 'booking' } }}>{t('search.comparison.chooseService')}</Link>
        </div>
      </td>
    ))}</tr></tbody></table></div>
  </div></main>;
}
