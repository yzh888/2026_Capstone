export const dimensions = [
  ['overallRating', 'Overall Rating', 'overall'],
  ['serviceQualityRating', 'Quality', 'serviceQuality'],
  ['communicationRating', 'Communication', 'communication'],
  ['priceSatisfactionRating', 'Price', 'priceSatisfaction'],
  ['punctualityRating', 'Punctuality', 'punctuality'],
] as const;
export type RatingKey = typeof dimensions[number][0];
export type ReviewInput = Record<RatingKey, number> & { reviewText?: string | null };
export type BookingReview = ReviewInput & { id: string };
export interface RatingSummary {
  providerId: string;
  reviewCount: number;
  averages: Record<typeof dimensions[number][2], number | null>;
  distribution: Record<string, number>;
}
export interface TrustScore { providerId: string; score: number; status: string; version: string }
export const emptyRatings: Record<RatingKey, number> = { overallRating: 0, serviceQualityRating: 0, communicationRating: 0, priceSatisfactionRating: 0, punctualityRating: 0 };
export function validRatings(value: Record<RatingKey, number>) {
  return dimensions.every(([key]) => Number.isInteger(value[key]) && value[key] >= 1 && value[key] <= 5);
}
export function statusLabel(status?: string | null) {
  const labels: Record<string, string> = { verified: 'Verified', unverified: 'Unverified', pending: 'Pending', rejected: 'Rejected', suspended: 'Suspended', insufficient_data: 'Insufficient data', provisional: 'Provisional', final: 'Final' };
  return (status && labels[status]) || 'Unavailable';
}
