export type UserRole = "customer" | "provider" | "admin";

export interface User {
  id: string;
  email: string;
  phone: string | null;
  displayName: string;
  accountStatus: string;
  /** Public URL of the account photo; null or missing when none is set. */
  profileImageUrl?: string | null;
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

export interface AuthSession {
  user: User;
  tokens: AuthTokens;
}
export interface LoginRequest {
  email: string;
  password: string;
}
export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
}
export interface UpdateProfileRequest {
  displayName?: string;
  phone?: string | null;
}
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
  operationalStatus?: string;
  ratingAverage: number | null;
  ratingCount: number;
  profileImageUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export type CustomerAccountStatus = "pending" | "active" | "suspended" | "closed";
export type MutableCustomerAccountStatus = "active" | "suspended";

export interface AdminCustomerListItem {
  id: string;
  displayName: string;
  accountStatus: CustomerAccountStatus;
  roles: UserRole[];
  createdAt: string;
}

export interface AdminCustomerDetail extends AdminCustomerListItem {
  email: string;
  updatedAt: string;
}

export interface AdminCustomerListQuery {
  page?: number;
  limit?: number;
  status?: CustomerAccountStatus;
  q?: string;
}

export interface UpdateAdminCustomerStatusRequest {
  accountStatus: MutableCustomerAccountStatus;
}

export interface AdminCustomersResponse {
  customers: AdminCustomerListItem[];
  pagination: Pagination;
}

export interface AdminCustomerResponse {
  customer: AdminCustomerDetail;
}

export type AdminProviderOperationalStatus = "active" | "suspended";
export type AdminProviderVerificationStatus = "unverified" | "pending" | "verified" | "rejected" | "suspended";

export interface AdminProviderListItem {
  id: string;
  userId: string;
  businessName: string;
  ownerDisplayName: string;
  accountStatus: CustomerAccountStatus;
  hasProviderRole: boolean;
  verificationStatus: AdminProviderVerificationStatus;
  operationalStatus: AdminProviderOperationalStatus;
  createdAt: string;
}

export interface AdminProviderDetail extends AdminProviderListItem {
  ownerEmail: string;
  profileDescription: string | null;
  experienceYears: number;
  ratingAverage: number;
  ratingCount: number;
  updatedAt: string;
}

export interface AdminProviderListQuery {
  page?: number;
  limit?: number;
  operationalStatus?: AdminProviderOperationalStatus;
  accountStatus?: CustomerAccountStatus;
  verificationStatus?: AdminProviderVerificationStatus;
  q?: string;
}

export interface UpdateAdminProviderStatusRequest {
  operationalStatus: AdminProviderOperationalStatus;
}

export interface AdminProvidersResponse {
  providers: AdminProviderListItem[];
  pagination: Pagination;
}

export interface AdminProviderResponse {
  provider: AdminProviderDetail;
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
  matchedLocation?: {
    district?: string | null;
    city?: string | null;
  } | null;
  createdAt: string;

  // AI recommend
  skills?: string[];
  categorySlug?: string;

  rank?: number;
  finalScore?: number;

  factorScores?: {
    semantic: number;
    location: number;
    availability: number;
    rating: number;
    price: number;
    experience: number;
    verification: number;
  };

  rankingReasons?: string[];
  rankingReasonCodes?: ServerTextCode[];
}

/** A stable code (with values) for server text, so it can be shown in the user's language. */
export interface ServerTextCode {
  code: string | null;
  params?: Record<string, number | string>;
}

export interface SuggestedSearch {
  code?: string;
  label: string;
  query: string;
}
export interface Category {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  isActive: boolean;
}
export type ServiceStatus = "draft" | "active" | "inactive" | "archived";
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
export interface ServicePayload {
  categoryId: string;
  title: string;
  description: string;
  priceMinor: number;
  currency?: string;
  skills?: string[];
  status?: ServiceStatus;
  pricing?: ServicePricingInput;
}
export interface ServicePricingInput {
  priceKind: "fixed" | "rate" | "starting";
  unit: "job" | "hour" | "item" | "square_metre";
  inclusions: {
    labor: boolean;
    materials: boolean;
    tax: boolean;
    travel: boolean;
  };
}
export interface PricingDeclarationDetails {
  basis: {
    price_kind: ServicePricingInput["priceKind"];
    unit: ServicePricingInput["unit"];
    quantity: string;
  };
  scope: {
    inclusions: Record<keyof ServicePricingInput["inclusions"], "included" | "excluded" | "not_applicable">;
  };
}
export interface ServiceDescriptionDraft {
  description: string;
  language: "en" | "tr";
  modelVersion: string;
  promptVersion: string;
}
export interface Location {
  id: string;
  countryCode: string;
  city: string;
  district: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
}
export interface SearchLocation {
  placeId?: string;
  label: string;
  latitude: number;
  longitude: number;
}
export interface LocationSuggestion
  extends SearchLocation {
  placeId: string;
  mainText: string;
  secondaryText: string;
  resultType: string | null;
  // Opaque, short-lived proof of the selected place; sent back unchanged.
  selectionToken: string;
}
export interface LocationSuggestionsResponse {
  suggestions: LocationSuggestion[];
}
export interface ResolveLocationResponse {
  location: Location;
  created: boolean;
}
export interface ServiceArea {
  id: string;
  providerId: string;
  locationId: string;
  radiusKm: number;
  location?: { countryCode: string; city: string; district: string | null };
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
export interface AvailabilityPayload {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  timezone: string;
  validFrom?: string | null;
  validUntil?: string | null;
  isAvailable?: boolean;
}
export interface PortfolioItem {
  id: string;
  providerId: string;
  serviceId: string | null;
  mediaType: "image" | "video";
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  caption: string | null;
  sortOrder: number;
  isPublic: boolean;
  originalFilename: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  createdAt: string;
  updatedAt: string;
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
  verificationStatus: "pending" | "verified" | "rejected" | "expired";
  verifiedAt: string | null;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
  credentialNumber?: string | null;
  originalFilename?: string | null;
}
export interface Review {
  id: string;
  providerId: string;
  overallRating: number;
  reviewText: string | null;
}

export interface Conversation {
  id: string;
  customerId: string;
  customerDisplayName?: string;
  providerId: string;
  serviceRequestId: string | null;
  bookingId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  sentAt: string;
  readAt: string | null;
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  metadata: {
    conversationId?: string;
    messageId?: string;
    requestId?: string;
    quoteId?: string;
    bookingId?: string;
    [key: string]: unknown;
  } | null;
  readAt: string | null;
  createdAt: string;
}

export type ReferenceRequestStatus = "pending" | "accepted" | "declined" | "answered";

export interface ReferenceRequest {
  id: string;
  providerId: string;
  serviceRequestId?: string;
  requestMessage: string | null;
  responseText: string | null;
  status: ReferenceRequestStatus;
  decisionAt: string | null;
  answeredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReferenceRequestsResponse {
  referenceRequests: ReferenceRequest[];
  pagination: Pagination;
}

export type ServiceRequestUrgency = "low" | "normal" | "high" | "emergency";
export type ServiceRequestStatus = "draft" | "open" | "matched" | "quoted" | "booked" | "cancelled" | "closed";
export type ProviderResponseStatus = 'pending' | 'needs_information' | 'declined';

export interface ServiceRequest {
  id: string;
  customerId?: string;
  categoryId: string | null;
  locationId: string;
  location?: Location;
  providerId?: string | null;
  serviceId?: string | null;
  rawQuery: string;
  description: string | null;
  budgetMinMinor: number | null;
  budgetMaxMinor: number | null;
  currency: string;
  preferredStartAt: string | null;
  preferredEndAt: string | null;
  urgency: ServiceRequestUrgency;
  status: ServiceRequestStatus;
  createdAt: string;
  updatedAt: string;
  providerResponseStatus?: ProviderResponseStatus;
  providerResponseNote?: string | null;
  providerResponseReason?: DeclineReasonCode | null;
  providerResponseUpdatedAt?: string | null;
}

export type DeclineReasonCode = 'unavailable_time' | 'service_area' | 'service_scope' | 'agreement' | 'other';

export interface DeclineProviderResponsePayload {
  status: 'declined';
  reason?: DeclineReasonCode;
  note?: string | null;
}

export interface InformationRequestResponse {
  serviceRequest: ServiceRequest;
  conversation: Conversation;
  message: Message;
}

export interface ServiceRequestAttachment {
  id: string;
  serviceRequestId: string;
  originalFilename: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4';
  sizeBytes: number;
  createdAt: string;
  downloadPath: string;
}

export interface CreateServiceRequestPayload {
  submissionId?: string;
  rawQuery: string;
  description?: string | null;
  categoryId?: string | null;
  locationId: string;
  providerId: string;
  serviceId?: string;
  budgetMinMinor?: number | null;
  budgetMaxMinor?: number | null;
  currency?: string;
  preferredStartAt?: string | null;
  preferredEndAt?: string | null;
  urgency?: ServiceRequestUrgency;
  status?: "draft" | "open";
}

export interface Quote {
  id: string;
  serviceRequestId: string;
  providerId: string;
  serviceId: string | null;
  amountMinor: number;
  currency: string;
  message: string | null;
  proposedStartAt: string | null;
  proposedEndAt: string | null;
  timeWindowConfirmed?: boolean;
  outsideAvailabilityConfirmed?: boolean;
  status: "pending" | "accepted" | "rejected" | "withdrawn" | "expired";
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateQuotePayload {
  serviceId?: string | null;
  amountMinor: number;
  currency?: string;
  message?: string | null;
  proposedStartAt?: string | null;
  proposedEndAt?: string | null;
  confirmOutsideAvailability?: boolean;
  expiresAt?: string | null;
}

export interface UpdateQuotePayload extends Partial<CreateQuotePayload> {
  status?: "accepted" | "rejected" | "withdrawn";
}

export interface ServiceRequestsResponse {
  serviceRequests: ServiceRequest[];
  pagination: Pagination;
}

export interface QuotesResponse {
  quotes: Quote[];
  pagination: Pagination;
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface SearchResponse {
  results: SearchResult[];
  pagination: Pagination;
}

export interface AssistantGuidanceResponse {
  intent: 'greeting' | 'out_of_scope' | 'needs_detail' | 'service_request';
  messageCode?: string | null;
  message: string | null;
  suggestedQueries: SuggestedSearch[];
}

export interface SemanticPreviewResponse extends SearchResponse {
  recommendationMethod: 'semantic_preview';
  needsClarification: boolean;
  messageCode?: string;
  message: string;
}

//AI
export interface RecommendationResponse extends SearchResponse {
  requestId: string;
  userId: string | null;
  recommendationMethod: 'ai_v2';
  needsClarification: boolean;
  messageCode?: string;
  message: string;
  clarificationQuestion: string | null;
  clarificationQuestionCode?: string | null;
  suggestedQueries: SuggestedSearch[];
  semanticConfidence?: number;

  parsedRequest: {
    categorySlug: string | null;
    categoryMethod: 'rule_or_explicit' | 'ai_fallback' | 'semantic_global_fallback';
    semanticInferredCategorySlug?: string | null;
    preferredDate: string | null;
    preferredTime: string | null;
    urgency: string;
    budgetMinMinor: number | null;
    budgetMaxMinor: number | null;
  };
}

export interface CategoriesResponse {
  categories: Category[];
  pagination: Pagination;
}

export interface LocationsResponse {
  locations: Location[];
  pagination: Pagination;
}
export interface ApiErrorBody {
  error?: { code?: string; message?: string; details?: ApiErrorDetail[] | Record<string, unknown> };
}

export type BookingStatus = 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
export interface Booking {
  id: string;
  customerId: string;
  providerId: string;
  serviceId: string | null;
  serviceRequestId: string;
  quoteId: string;
  locationId: string;
  startsAt: string;
  endsAt: string;
  agreedPriceMinor: number;
  currency: string;
  status: BookingStatus;
  createdAt: string;
  updatedAt: string;
}

export type PaymentStatus = 'pending' | 'authorized' | 'succeeded' | 'failed' | 'refunded' | 'cancelled';

export type RefundReason = 'requested_by_customer' | 'duplicate' | 'fraudulent';
export interface RefundResponse {
  payment: Payment;
  refund: { id: string; status: 'pending' | 'succeeded'; amountMinor: number; currency: string; reason: RefundReason };
}

export type AdminReportDays = 7 | 30 | 90;

export interface AdminReportPeriod {
  days: AdminReportDays;
  startAt: string;
  endAtExclusive: string;
}

export interface AdminFinancialSummary {
  currency: string;
  period: AdminReportPeriod;
  succeededAmountMinor: string;
  succeededCount: number;
  statusCounts: Record<PaymentStatus, number>;
}

export interface AdminFinancialTrend {
  currency: string;
  period: AdminReportPeriod;
  trend: Array<{ date: string; succeededAmountMinor: string }>;
}

export interface AdminBookingTrend {
  period: AdminReportPeriod;
  trend: Array<{ date: string; count: number }>;
}

export interface Payment {
  id: string;
  bookingId: string;
  payerId: string;
  processor: string;
  externalPaymentId: string | null;
  amountMinor: number;
  currency: string;
  status: PaymentStatus;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StripePaymentDetails {
  paymentIntentId: string;
  status: string;
  card?: {
    brand: string;
    last4: string;
    expMonth: number;
    expYear: number;
  } | null;
  decline?: {
    code: string | null;
    message: string | null;
  } | null;
}

export interface CreateStripePaymentResponse {
  payment: Payment;
  stripe: StripePaymentDetails & {
    clientSecret: string;
    publishableKey: string;
  };
}

export interface SyncStripePaymentResponse {
  payment: Payment;
  stripe: StripePaymentDetails;
}
