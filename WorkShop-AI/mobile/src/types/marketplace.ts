import type { Category } from '@/src/types/search';

export interface ProviderProfile {
  id: string;
  userId: string;
  businessName: string;
  profileDescription: string | null;
  experienceYears: number;
  verificationStatus: string;
  operationalStatus?: string;
  ratingAverage: number | null;
  ratingCount: number;
  profileImageUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ServiceStatus = 'draft' | 'active' | 'inactive' | 'archived';

export interface Service {
  id: string;
  providerId: string;
  categoryId: string;
  title: string;
  description: string;
  priceMinor: number;
  currency: string;
  skills: string[];
  status: ServiceStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceArea {
  id: string;
  providerId: string;
  locationId: string;
  radiusKm: number;
  location?: {
    countryCode: string;
    city: string;
    district: string | null;
  };
}

export interface Availability {
  id: string;
  providerId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  timezone: string;
  validFrom: string | null;
  validUntil: string | null;
  isAvailable: boolean;
}

export interface PortfolioItem {
  id: string;
  providerId: string;
  serviceId: string | null;
  mediaType: 'image' | 'video';
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  caption: string | null;
  sortOrder: number;
  isPublic: boolean;
}

export interface Credential {
  id: string;
  providerId: string;
  categoryId: string | null;
  credentialTypeCode: string;
  credentialName: string | null;
  issuer: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  verificationStatus: 'pending' | 'verified' | 'rejected' | 'expired';
  verifiedAt: string | null;
  isPublic: boolean;
}

export interface Review {
  id: string;
  providerId: string;
  overallRating: number;
  reviewText: string | null;
  createdAt: string;
}

export interface ProviderDetailData {
  provider: ProviderProfile;
  services: Service[];
  categories: Category[];
  serviceAreas: ServiceArea[];
  availability: Availability[];
  portfolio: PortfolioItem[];
  credentials: Credential[];
  reviews: Review[];
  unavailableSections: string[];
}
