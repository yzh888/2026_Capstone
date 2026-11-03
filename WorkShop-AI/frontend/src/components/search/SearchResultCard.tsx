import { useTranslation } from 'react-i18next';
import { formatLocale } from '../../i18n';
import { useServiceImages } from '../../hooks/useServiceImages';
import type { SearchResult } from '../../types/api';
import { categoryLabel } from '../../utils/category';
import { formatMinorCurrency } from '../../utils/currency';

const categoryStyles: Record<string, string> = {
  Cleaning: 'sage',
  Electrician: 'sky',
  Plumbing: 'blue',
  Locksmith: 'sand',
  'Air-conditioner Maintenance': 'mint',
  'Home Appliance Repair': 'lilac',
};

function categoryMark(categoryName: string) {
  return categoryName
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
}

function oneDecimal(value: number) {
  return new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

function Rating({ average, count }: { average: number; count: number }) {
  const { t } = useTranslation();
  if (count === 0) return <span className="search-result-rating search-result-rating--empty">{t('search.card.noRatings')}</span>;
  return <span className="search-result-rating" aria-label={t('search.card.ratedAria', { average: oneDecimal(average), total: count })}><span aria-hidden="true">★</span> {oneDecimal(average)} ({count})</span>;
}

interface SearchResultCardProps {
  result: SearchResult;
  onViewDetails: (result: SearchResult, trigger: HTMLButtonElement) => void;
  compared?: boolean;
  compareDisabled?: boolean;
  onToggleCompare?: (result: SearchResult) => void;
}

export function SearchResultCard({ result, onViewDetails, compared = false, compareDisabled = false, onToggleCompare }: SearchResultCardProps) {
  const { t } = useTranslation();
  const categoryName = categoryLabel(result.categoryName, result.categorySlug);
  const tone = categoryStyles[result.categoryName] ?? 'sage';
  // First portfolio photo the provider linked to this service, if any.
  const imageUrl = useServiceImages([{ providerId: result.providerId, serviceId: result.serviceId }]).get(result.serviceId);
  return <article className="search-result-card">
    {imageUrl ? (
      <div className={`search-result-visual search-result-visual--${tone}`} aria-hidden="true" style={{ padding: 0, overflow: 'hidden' }}>
        <img src={imageUrl} alt="" loading="lazy" style={{ display: 'block', width: '100%', height: '100%', minHeight: 126, objectFit: 'cover' }} />
      </div>
    ) : (
      <div className={`search-result-visual search-result-visual--${tone}`} aria-hidden="true">
        <span>{categoryMark(result.categoryName)}</span>
        <small>{categoryName}</small>
      </div>
    )}

    <div className="search-result-content">
      <div className="search-result-heading">
        <div>
          <p className="search-result-category">{categoryName}</p>
          <h2 className="search-result-title">{result.title}</h2>
          <p className="search-result-business">{result.businessName}</p>
        </div>

        <div className="search-result-badges">
          {result.verificationStatus === 'verified' ? (
            <span className="search-result-verified">
              <span aria-hidden="true">✓</span> {t('search.common.verified')}
            </span>
          ) : null}
        </div>

      </div>

      <div className="search-result-meta">
        <Rating average={result.ratingAverage} count={result.ratingCount} />
        {result.distanceKm !== null ? <span className="search-result-distance">{t('search.card.kmAway', { distance: oneDecimal(result.distanceKm) })}</span> : null}
      </div>

      {result.description ? <p className="search-result-description">{result.description}</p> : null}

      <div className="search-result-footer">
        <div className="search-result-price"><span>{t('search.card.listedPrice')}</span><strong>{formatMinorCurrency(result.priceMinor, result.currency)}</strong></div>
        <div className="search-result-actions">
          <button type="button" onClick={(event) => onViewDetails(result, event.currentTarget)}>{t('search.card.viewDetails')}</button>
          {onToggleCompare ? <button type="button" disabled={compareDisabled && !compared} onClick={() => onToggleCompare(result)}>{compared ? t('search.selection.remove') : t('search.selection.add')}</button> : null}
        </div>
      </div>
    </div>
  </article>;
}
