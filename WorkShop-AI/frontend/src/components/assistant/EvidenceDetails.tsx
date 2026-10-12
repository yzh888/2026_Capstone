import type { AiRecommendation } from '../../types/aiV3';

export function EvidenceDetails({ recommendation }: { recommendation: AiRecommendation }) {
  return <details className="assistant-evidence"><summary>Listing freshness</summary>
    <p>Listing facts observed: <time dateTime={recommendation.observed_at}>{new Date(recommendation.observed_at).toLocaleString()}</time></p>
    <p>Evidence expiry: <time dateTime={recommendation.expires_at}>{new Date(recommendation.expires_at).toLocaleString()}</time></p>
  </details>;
}
