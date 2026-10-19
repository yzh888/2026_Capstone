import i18n from '../i18n';

/** [submitted field, label translation key, summary average field] */
export const dimensions = [
  ['overallRating', 'ratings.dimensions.overall', 'overall'],
  ['serviceQualityRating', 'ratings.dimensions.serviceQuality', 'serviceQuality'],
  ['communicationRating', 'ratings.dimensions.communication', 'communication'],
  ['priceSatisfactionRating', 'ratings.dimensions.priceSatisfaction', 'priceSatisfaction'],
  ['punctualityRating', 'ratings.dimensions.punctuality', 'punctuality'],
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
const knownStatuses = ['verified', 'unverified', 'pending', 'rejected', 'suspended', 'insufficient_data', 'provisional', 'final'];
export function statusLabel(status?: string | null) {
  return i18n.t(`ratings.status.${status && knownStatuses.includes(status) ? status : 'unavailable'}` as never) as string;
}
