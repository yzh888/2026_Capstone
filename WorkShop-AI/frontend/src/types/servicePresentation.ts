/** Public listing facts shared by ordinary search and grounded assistant details. */
export interface ServicePresentation {
  serviceId: string; providerId: string; title: string; businessName: string;
  categoryId: string; categoryName: string; currency: string; priceMinor: number | string;
  description?: string | null; ratingAverage: number | null; ratingCount: number;
  verificationStatus?: string; distanceKm?: number | null;
  distanceBasis?: 'service_area_centre'; referencePrice?: boolean;
}
