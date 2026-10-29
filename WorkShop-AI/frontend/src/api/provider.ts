import { apiRequest } from "./client";
import type {
  AdminProviderListQuery,
  AdminProviderResponse,
  AdminProvidersResponse,
  Availability,
  AvailabilityPayload,
  Category,
  CreateProviderRequest,
  Credential,
  Location,
  Pagination,
  PortfolioItem,
  ProviderProfile,
  Review,
  Service,
  ServiceDescriptionDraft,
  PricingDeclarationDetails,
  ServiceArea,
  ServicePayload,
  UpdateAdminProviderStatusRequest,
} from "../types/api";

type AdminProviderListOptions = AdminProviderListQuery & {
  signal?: AbortSignal;
};

export const providerApi = {
  listAdminProfiles: ({
    page = 1,
    limit = 20,
    operationalStatus,
    accountStatus,
    verificationStatus,
    q,
    signal,
  }: AdminProviderListOptions = {}) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (operationalStatus) query.set("operationalStatus", operationalStatus);
    if (accountStatus) query.set("accountStatus", accountStatus);
    if (verificationStatus) query.set("verificationStatus", verificationStatus);
    if (q) query.set("q", q);
    return apiRequest<AdminProvidersResponse>(`/admin/providers?${query}`, { signal });
  },
  getAdminProfile: (providerId: string, signal?: AbortSignal) =>
    apiRequest<AdminProviderResponse>(
      `/admin/providers/${encodeURIComponent(providerId)}`,
      { signal },
    ),
  updateAdminOperationalStatus: (
    providerId: string,
    payload: UpdateAdminProviderStatusRequest,
  ) => apiRequest<AdminProviderResponse>(
    `/admin/providers/${encodeURIComponent(providerId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  ),
  listProfiles: ({
    page = 1,
    limit = 20,
    verificationStatus,
    signal,
  }: {
    page?: number;
    limit?: number;
    verificationStatus?: string;
    signal?: AbortSignal;
  } = {}) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (verificationStatus) query.set("verificationStatus", verificationStatus);
    return apiRequest<{ providers: ProviderProfile[]; pagination: Pagination }>(
      `/providers?${query}`,
      { signal },
    );
  },
  createProfile: (payload: CreateProviderRequest) =>
    apiRequest<{ provider: ProviderProfile }>("/providers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getCurrent: () => apiRequest<{ provider: ProviderProfile }>("/providers/me"),
  getPublic: (id: string, signal?: AbortSignal) =>
    apiRequest<{ provider: ProviderProfile }>(`/providers/${id}`, { signal }, false),
  updateCurrent: (payload: Partial<CreateProviderRequest>) =>
    apiRequest<{ provider: ProviderProfile }>("/providers/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  uploadAvatar: (id: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    return apiRequest<{ provider: ProviderProfile }>(
      `/providers/${id}/avatar`,
      {
        method: "PUT",
        body,
      },
    );
  },
  removeAvatar: (id: string) =>
    apiRequest<{ provider: ProviderProfile }>(
      `/providers/${encodeURIComponent(id)}/avatar`,
      { method: "DELETE" },
    ),
  listServices: (providerId: string, status: string = "active") =>
    apiRequest<{ services: Service[]; pagination: Pagination }>(
      `/services?providerId=${providerId}&status=${status}`,
    ),
  listAdminServices: ({
    page = 1,
    limit = 10,
    status = "active",
    categoryId,
    providerId,
    signal,
  }: {
    page?: number;
    limit?: number;
    status?: Service["status"];
    categoryId?: string;
    providerId?: string;
    signal?: AbortSignal;
  } = {}) => {
    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      status,
    });
    if (categoryId) query.set("categoryId", categoryId);
    if (providerId) query.set("providerId", providerId);
    return apiRequest<{ services: Service[]; pagination: Pagination }>(
      `/services?${query}`,
      { signal },
    );
  },
  getService: (id: string, signal?: AbortSignal) =>
    apiRequest<{ service: Service }>(`/services/${encodeURIComponent(id)}`, { signal }),
  getServicePricing: (id: string, signal?: AbortSignal) =>
    apiRequest<{ pricing: { details: PricingDeclarationDetails | null } }>(
      `/pricing-declarations/service/${encodeURIComponent(id)}`,
      { signal },
    ),
  createService: (payload: ServicePayload) =>
    apiRequest<{ service: Service }>("/services", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  generateServiceDescription: (payload: {
    categoryName: string;
    title: string;
    skills: string[];
    serviceDetails?: string;
    tone?: "professional" | "friendly" | "concise";
    language?: "en" | "tr";
  }) =>
    apiRequest<{ draft: ServiceDescriptionDraft }>("/services/generate-description", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateService: (id: string, payload: Partial<ServicePayload>) =>
    apiRequest<{ service: Service }>(`/services/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deactivateService: (id: string) =>
    apiRequest<{ service: Service }>(`/services/${id}`, { method: "DELETE" }),
  listCategories: (signal?: AbortSignal) =>
    apiRequest<{ categories: Category[]; pagination: Pagination }>(
      "/categories?active=true&limit=100",
      { signal },
      false,
    ),
  listLocations: () =>
    apiRequest<{ locations: Location[]; pagination: Pagination }>(
      "/locations?limit=50",
      {},
      false,
    ),
  listServiceAreas: (id: string) =>
    apiRequest<{ serviceAreas: ServiceArea[]; pagination: Pagination }>(
      `/providers/${id}/service-areas?limit=50`,
      {},
      false,
    ),
  createServiceArea: (
    id: string,
    payload: { selectionToken: string; radiusKm: number },
  ) =>
    apiRequest<{ serviceArea: ServiceArea }>(`/providers/${id}/service-areas`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateServiceArea: (id: string, radiusKm: number) =>
    apiRequest<{ serviceArea: ServiceArea }>(`/provider-service-areas/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ radiusKm }),
    }),
  deleteServiceArea: (id: string) =>
    apiRequest<{ message: string }>(`/provider-service-areas/${id}`, {
      method: "DELETE",
    }),
  listAvailability: (id: string) =>
    apiRequest<{ availability: Availability[]; pagination: Pagination }>(
      `/providers/${id}/availability?limit=50`,
      {},
      false,
    ),
  createAvailability: (id: string, payload: AvailabilityPayload) =>
    apiRequest<{ availability: Availability }>(
      `/providers/${id}/availability`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  updateAvailability: (id: string, payload: Partial<AvailabilityPayload>) =>
    apiRequest<{ availability: Availability }>(`/availability/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteAvailability: (id: string) =>
    apiRequest<{ message: string }>(`/availability/${id}`, {
      method: "DELETE",
    }),
  listPortfolio: (id: string) =>
    apiRequest<{ items: PortfolioItem[]; pagination: Pagination }>(
      `/providers/${id}/portfolio?limit=50`,
      {},
      false,
    ),
  uploadPortfolio: (id: string, file: File, caption: string) => {
    const body = new FormData();
    body.append("file", file);
    if (caption) body.append("caption", caption);
    return apiRequest<{ item: PortfolioItem }>(`/providers/${id}/portfolio`, {
      method: "POST",
      body,
    });
  },
  listCredentials: (id: string, authenticated = true) =>
    apiRequest<{ credentials: Credential[]; pagination: Pagination }>(
      `/providers/${id}/credentials?limit=50`,
      {},
      authenticated,
    ),
  listCredentialsPage: (
    id: string,
    { page = 1, limit = 20, signal }: { page?: number; limit?: number; signal?: AbortSignal } = {},
  ) =>
    apiRequest<{ credentials: Credential[]; pagination: Pagination }>(
      `/providers/${encodeURIComponent(id)}/credentials?page=${page}&limit=${limit}`,
      { signal },
    ),
  uploadCredential: (id: string, file: File, name: string) => {
    const body = new FormData();
    body.append("file", file);
    body.append("credentialTypeCode", "professional_licence");
    if (name) body.append("credentialName", name);
    return apiRequest<{ credential: Credential }>(
      `/providers/${id}/credentials`,
      { method: "POST", body },
    );
  },
  listReviews: (id: string) =>
    apiRequest<{ reviews: Review[]; pagination: Pagination }>(
      `/providers/${id}/reviews?limit=10`,
      {},
      false,
    ),
};
