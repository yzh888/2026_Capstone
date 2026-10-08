import type { SearchResult } from '../../types/api';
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

function Rating({ average, count }: { average: number; count: number }) {
  if (count === 0) return <span className="search-result-rating search-result-rating--empty">No ratings yet</span>;
  return <span className="search-result-rating" aria-label={`Rated ${average.toFixed(1)} out of 5 from ${count} ratings`}><span aria-hidden="true">★</span> {average.toFixed(1)} ({count})</span>;
}

interface SearchResultCardProps {
  result: SearchResult;
  onViewDetails: (result: SearchResult, trigger: HTMLButtonElement) => void;
  compared?: boolean;
  compareDisabled?: boolean;
  onToggleCompare?: (result: SearchResult) => void;
}

export function SearchResultCard({ result, onViewDetails, compared = false, compareDisabled = false, onToggleCompare }: SearchResultCardProps) {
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
      <small>{result.categoryName}</small>
    </div>

    <div className="search-result-content">
      <div className="search-result-heading">
        <div>
          <p className="search-result-category">{result.categoryName}</p>
          <h2 className="search-result-title">{result.title}</h2>
          <p className="search-result-business">{result.businessName}</p>
        </div>

        <div className="search-result-badges">
          {aiTopRank ? (
            <span
              className={`search-result-ai-badge search-result-ai-badge--${aiTopRank}`}
            >
              AI recommendation #{aiTopRank}
            </span>
          ) : null}

          {result.verificationStatus === 'verified' ? (
            <span className="search-result-verified">
              <span aria-hidden="true">✓</span> Verified
            </span>
          ) : null}
        </div>

      </div>

      <div className="search-result-meta">
        <Rating average={result.ratingAverage} count={result.ratingCount} />
        {result.distanceKm !== null ? <span className="search-result-distance">{result.distanceKm.toFixed(1)} km away</span> : null}
      </div>

      {result.description ? <p className="search-result-description">{result.description}</p> : null}

      {aiTopRank && result.rankingReasons?.length ? (
        <div className="search-result-ai-reasons">
          <strong>Why AI recommends this service</strong>

          <ul>
            {result.rankingReasons.map((reason, index) => (
              <li key={`${reason}-${index}`}>
                {reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="search-result-footer">
        <div className="search-result-price"><span>Listed price</span><strong>{formatMinorCurrency(result.priceMinor, result.currency)}</strong></div>
        <div className="search-result-actions">
          <button type="button" onClick={(event) => onViewDetails(result, event.currentTarget)}>View details</button>
          {onToggleCompare ? <button type="button" disabled={compareDisabled && !compared} onClick={() => onToggleCompare(result)}>{compared ? 'Remove comparison' : 'Compare'}</button> : null}
        </div>
      </div>
    </div>
  </article>;
}
