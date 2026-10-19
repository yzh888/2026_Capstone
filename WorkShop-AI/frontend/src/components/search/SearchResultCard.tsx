import { useTranslation } from 'react-i18next';
import { formatLocale } from '../../i18n';
import type { SearchResult, ServerTextCode } from '../../types/api';
import { categoryLabel } from '../../utils/category';
import { formatMinorCurrency } from '../../utils/currency';
import { serverText } from '../../utils/serverText';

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

function reasonValues(params: ServerTextCode['params'] = {}) {
  const values: Record<string, string> = {};
  if (typeof params.distanceKm === 'number') values.distance = oneDecimal(params.distanceKm);
  if (typeof params.overlapPercent === 'number') values.overlap = new Intl.NumberFormat(formatLocale(), { style: 'percent' }).format(params.overlapPercent / 100);
  return values;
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
  const { t, i18n } = useTranslation();
  const categoryName = categoryLabel(result.categoryName, result.categorySlug);
  const tone = categoryStyles[result.categoryName] ?? 'sage';
  const aiTopRank =
    typeof result.rank === 'number' &&
      result.rank >= 1 &&
      result.rank <= 3
      ? result.rank
      : null;

  return <article className={['search-result-card', aiTopRank ? `search-result-card--ai-${aiTopRank}` : '',].filter(Boolean).join(' ')}>
    <div className={`search-result-visual search-result-visual--${tone}`} aria-hidden="true">
      <span>{categoryMark(result.categoryName)}</span>
      <small>{categoryName}</small>
    </div>

    <div className="search-result-content">
      <div className="search-result-heading">
        <div>
          <p className="search-result-category">{categoryName}</p>
          <h2 className="search-result-title">{result.title}</h2>
          <p className="search-result-business">{result.businessName}</p>
        </div>

        <div className="search-result-badges">
          {aiTopRank ? (
            <span
              className={`search-result-ai-badge search-result-ai-badge--${aiTopRank}`}
            >
              {t('search.card.aiBadge', { rank: aiTopRank })}
            </span>
          ) : null}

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

      {aiTopRank && result.rankingReasons?.length ? (
        <div className="search-result-ai-reasons">
          <strong>{t('search.card.whyAi')}</strong>

          <ul>
            {result.rankingReasons.map((reason, index) => (
              <li key={`${reason}-${index}`}>
                {serverText(i18n, 'reasons', result.rankingReasonCodes?.[index]?.code, reason, reasonValues(result.rankingReasonCodes?.[index]?.params))}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="search-result-footer">
        <div className="search-result-price"><span>{t('search.card.listedPrice')}</span><strong>{formatMinorCurrency(result.priceMinor, result.currency)}</strong></div>
        <div className="search-result-actions">
          <button type="button" onClick={(event) => onViewDetails(result, event.currentTarget)}>{t('search.card.viewDetails')}</button>
          {onToggleCompare ? <button type="button" disabled={compareDisabled && !compared} onClick={() => onToggleCompare(result)}>{compared ? t('search.card.removeComparison') : t('search.common.compare')}</button> : null}
        </div>
      </div>
    </div>
  </article>;
}
