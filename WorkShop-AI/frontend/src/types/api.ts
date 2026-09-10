export type UserRole = 'customer' | 'provider' | 'admin';

export interface User {
  id: string;
  email: string;
  phone: string | null;
  displayName: string;
  accountStatus: string;
  roles: UserRole[];
  createdAt: string;
  updatedAt: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  accessExpiresIn: string;
  refreshExpiresIn: string;
}

export interface AuthSession { user: User; tokens: AuthTokens }
export interface LoginRequest { email: string; password: string }
export interface RegisterRequest { name: string; email: string; password: string }
export interface UpdateProfileRequest { displayName?: string; phone?: string | null }
export interface CreateProviderRequest {
  businessName: string;
  profileDescription?: string;
  experienceYears?: number;
}

export interface ProviderProfile {
  id: string;
  userId: string;
  businessName: string;
  profileDescription: string | null;
  experienceYears: number;
  verificationStatus: string;
  ratingAverage: number | null;
  ratingCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SearchResult {
  serviceId: string;
  title: string;
  description: string;
  priceMinor: number;
  currency: string;
  categoryId: string;
  categoryName: string;
  providerId: string;
  businessName: string;
  ratingAverage: number;
  ratingCount: number;
  verificationStatus: string;
  distanceKm: number | null;
  createdAt: string;
}

export interface Category {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  isActive: boolean;
}

export interface Location {
  id: string;
  countryCode: string;
  city: string;
  district: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface SearchResponse {
  results: SearchResult[];
  pagination: Pagination;
}

export interface CategoriesResponse {
  categories: Category[];
  pagination: Pagination;
}

export interface LocationsResponse {
  locations: Location[];
  pagination: Pagination;
}

export interface ApiErrorDetail { field?: string; message: string }
export interface ApiErrorBody {
  error?: { code?: string; message?: string; details?: ApiErrorDetail[] };
}
