import { apiClient, currentApiAccountId } from '@/src/api/client';
import type { Category, Pagination } from '@/src/types/search';
import type {
  Availability,
  Credential,
  PortfolioItem,
  ProviderProfile,
  Service,
  ServiceArea,
} from '@/src/types/marketplace';

export type ProviderFile = { uri: string; name: string; mimeType: string };
export type ServiceDraft = Pick<Service, 'categoryId' | 'title' | 'description' | 'priceMinor' | 'currency' | 'skills' | 'status'>;
export type ServicePricingInput = {
  priceKind: 'fixed' | 'rate' | 'starting';
  unit: 'job' | 'hour' | 'item' | 'square_metre';
  inclusions: { labor: boolean; materials: boolean; tax: boolean; travel: boolean };
};
export type ServicePayload = ServiceDraft & { pricing: ServicePricingInput };
export type ServiceDescriptionDraft = {
  description: string;
  language: 'en' | 'tr';
  modelVersion: string;
  promptVersion: string;
};
export type PricingDeclarationDetails = {
  basis: { price_kind: ServicePricingInput['priceKind']; unit: ServicePricingInput['unit']; quantity: string };
  scope: {
    inclusions: Record<keyof ServicePricingInput['inclusions'], 'included' | 'excluded' | 'not_applicable'>;
  };
};
export type AvailabilityDraft = Pick<Availability, 'dayOfWeek' | 'startTime' | 'endTime' | 'timezone' | 'validFrom' | 'validUntil' | 'isAvailable'>;

export interface ProviderWorkspace {
  provider: ProviderProfile;
  services: Service[];
  servicesPagination?: Pagination;
  serviceAreas: ServiceArea[];
  availability: Availability[];
  categories: Category[];
  portfolio: PortfolioItem[];
  credentials: Credential[];
}

const CACHE_TTL = 45_000;
let workspaceCache: { value: ProviderWorkspace; expiresAt: number } | null = null;
let workspaceFlight: Promise<ProviderWorkspace> | null = null;
let workspaceOwner: string | null = null;
let workspaceRevision = 0;
function checkWorkspaceOwner() {
  const owner = currentApiAccountId();
  if (owner !== workspaceOwner) { workspaceOwner = owner; workspaceRevision++; workspaceCache = null; workspaceFlight = null; }
  return owner;
}

function multipart(file: ProviderFile, extra: Record<string, string> = {}) {
  const body = new FormData();
  body.append('file', { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob);
  Object.entries(extra).forEach(([key, value]) => { if (value) body.append(key, value); });
  return body;
}

function replaceWorkspace(mutator: (current: ProviderWorkspace) => ProviderWorkspace) {
  checkWorkspaceOwner();
  if (workspaceCache) {
    workspaceRevision++; workspaceFlight = null;
    workspaceCache = { ...workspaceCache, value: mutator(workspaceCache.value) };
  }
}

export const providerApi = {
  async workspace(force = false): Promise<ProviderWorkspace> {
    const owner = checkWorkspaceOwner(), revision = workspaceRevision;
    if (!force && workspaceCache && workspaceCache.expiresAt > Date.now()) return workspaceCache.value;
    if (workspaceFlight) return workspaceFlight;
    const flight = (async () => {
      const { provider } = await apiClient.get<{ provider: ProviderProfile }>('/providers/me');
      if (currentApiAccountId() !== owner || revision !== workspaceRevision || provider.userId !== owner) throw new Error('The signed-in provider changed. Please try again.');
      const [serviceGroups, serviceAreas, availability, categories, portfolio, credentials] = await Promise.all([
        Promise.all(['active', 'draft', 'inactive'].map((status) =>
          apiClient.get<{ services: Service[]; pagination: Pagination }>('/services', { query: { providerId: provider.id, status, limit: 50 } }),
        )),
        apiClient.get<{ serviceAreas: ServiceArea[] }>(`/providers/${provider.id}/service-areas`, { authenticated: false, query: { limit: 50 } }),
        apiClient.get<{ availability: Availability[] }>(`/providers/${provider.id}/availability`, { authenticated: false, query: { limit: 50 } }),
        apiClient.get<{ categories: Category[] }>('/categories', { authenticated: false, query: { active: true, limit: 50 } }),
        apiClient.get<{ items: PortfolioItem[] }>(`/providers/${provider.id}/portfolio`, { authenticated: false, query: { limit: 50 } }),
        apiClient.get<{ credentials: Credential[] }>(`/providers/${provider.id}/credentials`, { query: { limit: 50 } }),
      ]);
      const value = { provider, services: serviceGroups.flatMap((group) => group.services), servicesPagination: serviceGroups[0].pagination, serviceAreas: serviceAreas.serviceAreas, availability: availability.availability, categories: categories.categories, portfolio: portfolio.items, credentials: credentials.credentials };
      if (currentApiAccountId() !== owner || revision !== workspaceRevision || provider.userId !== owner) throw new Error('The signed-in provider changed. Please try again.');
      workspaceCache = { value, expiresAt: Date.now() + CACHE_TTL };
      return value;
    })();
    workspaceFlight = flight;
    try { return await flight; } finally { if (workspaceFlight === flight) workspaceFlight = null; }
  },
  invalidate() { workspaceRevision++; workspaceCache = null; workspaceFlight = null; },
  async updateProfile(payload: Partial<Pick<ProviderProfile, 'businessName' | 'profileDescription' | 'experienceYears'>>) {
    const result = await apiClient.patch<{ provider: ProviderProfile }>('/providers/me', { body: payload });
    replaceWorkspace((current) => ({ ...current, provider: result.provider }));
    return result;
  },
  async createService(payload: ServicePayload) {
    const result = await apiClient.post<{ service: Service }>('/services', { body: payload });
    replaceWorkspace((current) => ({ ...current, services: [result.service, ...current.services] }));
    return result;
  },
  generateServiceDescription(payload: {
    categoryName: string;
    title: string;
    skills: string[];
    serviceDetails?: string;
    tone?: 'professional' | 'friendly' | 'concise';
    language?: 'en' | 'tr';
  }, signal?: AbortSignal) {
    return apiClient.post<{ draft: ServiceDescriptionDraft }>('/services/generate-description', {
      body: payload,
      signal,
    });
  },
  getServicePricing(id: string, signal?: AbortSignal) {
    return apiClient.getFresh<{ pricing: { details: PricingDeclarationDetails | null } }>(
      `/pricing-declarations/service/${encodeURIComponent(id)}`,
      { signal },
    );
  },
  async updateService(id: string, payload: Partial<ServicePayload>) {
    const result = await apiClient.patch<{ service: Service }>(`/services/${id}`, { body: payload });
    replaceWorkspace((current) => ({ ...current, services: current.services.map((item) => item.id === id ? result.service : item) }));
    return result;
  },
  async deactivateService(id: string) {
    const result = await apiClient.delete<{ service: Service }>(`/services/${id}`);
    replaceWorkspace((current) => ({ ...current, services: current.services.map((item) => item.id === id ? result.service : item) }));
    return result;
  },
  // selectionToken comes from a location suggestion and is sent back unchanged.
  async createArea(providerId: string, selectionToken: string, radiusKm: number) {
    const result = await apiClient.post<{ serviceArea: ServiceArea }>(`/providers/${providerId}/service-areas`, { body: { selectionToken, radiusKm } });
    replaceWorkspace((current) => ({ ...current, serviceAreas: [...current.serviceAreas, result.serviceArea] }));
    return result;
  },
  async updateArea(id: string, radiusKm: number) {
    const result = await apiClient.patch<{ serviceArea: ServiceArea }>(`/provider-service-areas/${id}`, { body: { radiusKm } });
    replaceWorkspace((current) => ({ ...current, serviceAreas: current.serviceAreas.map((item) => item.id === id ? result.serviceArea : item) }));
    return result;
  },
  async deleteArea(id: string) {
    await apiClient.delete(`/provider-service-areas/${id}`);
    replaceWorkspace((current) => ({ ...current, serviceAreas: current.serviceAreas.filter((item) => item.id !== id) }));
  },
  async uploadAvatar(providerId: string, file: ProviderFile) {
    const result = await apiClient.put<{ provider: ProviderProfile }>(`/providers/${providerId}/avatar`, { body: multipart(file) });
    replaceWorkspace((current) => ({ ...current, provider: result.provider }));
    return result;
  },
  async uploadPortfolio(providerId: string, file: ProviderFile, caption = '') {
    const result = await apiClient.post<{ item: PortfolioItem }>(`/providers/${providerId}/portfolio`, { body: multipart(file, { caption }) });
    replaceWorkspace((current) => ({ ...current, portfolio: [result.item, ...current.portfolio] }));
    return result;
  },
  async uploadCredential(providerId: string, file: ProviderFile, credentialName = '') {
    const result = await apiClient.post<{ credential: Credential }>(`/providers/${providerId}/credentials`, { body: multipart(file, { credentialTypeCode: 'professional_licence', credentialName }) });
    replaceWorkspace((current) => ({ ...current, credentials: [result.credential, ...current.credentials] }));
    return result;
  },
  async createAvailability(providerId: string, payload: AvailabilityDraft) {
    const result = await apiClient.post<{ availability: Availability }>(`/providers/${providerId}/availability`, { body: payload });
    replaceWorkspace((current) => ({ ...current, availability: [...current.availability, result.availability] }));
    return result;
  },
  async updateAvailability(id: string, payload: Partial<AvailabilityDraft>) {
    const result = await apiClient.patch<{ availability: Availability }>(`/availability/${id}`, { body: payload });
    replaceWorkspace((current) => ({ ...current, availability: current.availability.map((item) => item.id === id ? result.availability : item) }));
    return result;
  },
  async deleteAvailability(id: string) {
    await apiClient.delete(`/availability/${id}`);
    replaceWorkspace((current) => ({ ...current, availability: current.availability.filter((item) => item.id !== id) }));
  },
};
