import { apiClient } from '@/src/api/client';
import type { Category } from '@/src/types/search';
import type {
  Availability,
  Credential,
  PortfolioItem,
  ProviderProfile,
  Service,
  ServiceArea,
} from '@/src/types/marketplace';
import type { Location } from '@/src/types/serviceRequests';

export type ProviderFile = { uri: string; name: string; mimeType: string };
export type ServiceDraft = Pick<Service, 'categoryId' | 'title' | 'description' | 'priceMinor' | 'currency' | 'skills' | 'status'>;
export type AvailabilityDraft = Pick<Availability, 'dayOfWeek' | 'startTime' | 'endTime' | 'timezone' | 'validFrom' | 'validUntil' | 'isAvailable'>;

export interface ProviderWorkspace {
  provider: ProviderProfile;
  services: Service[];
  serviceAreas: ServiceArea[];
  availability: Availability[];
  categories: Category[];
  locations: Location[];
  portfolio: PortfolioItem[];
  credentials: Credential[];
}

const CACHE_TTL = 45_000;
let workspaceCache: { value: ProviderWorkspace; expiresAt: number } | null = null;
let workspaceFlight: Promise<ProviderWorkspace> | null = null;

function multipart(file: ProviderFile, extra: Record<string, string> = {}) {
  const body = new FormData();
  body.append('file', { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob);
  Object.entries(extra).forEach(([key, value]) => { if (value) body.append(key, value); });
  return body;
}

function replaceWorkspace(mutator: (current: ProviderWorkspace) => ProviderWorkspace) {
  if (workspaceCache) workspaceCache = { ...workspaceCache, value: mutator(workspaceCache.value) };
}

export const providerApi = {
  async workspace(force = false): Promise<ProviderWorkspace> {
    if (!force && workspaceCache && workspaceCache.expiresAt > Date.now()) return workspaceCache.value;
    if (workspaceFlight) return workspaceFlight;
    workspaceFlight = (async () => {
      const { provider } = await apiClient.get<{ provider: ProviderProfile }>('/providers/me');
      const [services, serviceAreas, availability, categories, locations, portfolio, credentials] = await Promise.all([
        apiClient.get<{ services: Service[] }>('/services', { query: { providerId: provider.id, limit: 50 } }),
        apiClient.get<{ serviceAreas: ServiceArea[] }>(`/providers/${provider.id}/service-areas`, { authenticated: false, query: { limit: 50 } }),
        apiClient.get<{ availability: Availability[] }>(`/providers/${provider.id}/availability`, { authenticated: false, query: { limit: 50 } }),
        apiClient.get<{ categories: Category[] }>('/categories', { authenticated: false, query: { active: true, limit: 50 } }),
        apiClient.get<{ locations: Location[] }>('/locations', { authenticated: false, query: { limit: 50 } }),
        apiClient.get<{ items: PortfolioItem[] }>(`/providers/${provider.id}/portfolio`, { authenticated: false, query: { limit: 50 } }),
        apiClient.get<{ credentials: Credential[] }>(`/providers/${provider.id}/credentials`, { query: { limit: 50 } }),
      ]);
      const value = { provider, services: services.services, serviceAreas: serviceAreas.serviceAreas, availability: availability.availability, categories: categories.categories, locations: locations.locations, portfolio: portfolio.items, credentials: credentials.credentials };
      workspaceCache = { value, expiresAt: Date.now() + CACHE_TTL };
      return value;
    })();
    try { return await workspaceFlight; } finally { workspaceFlight = null; }
  },
  invalidate() { workspaceCache = null; },
  async updateProfile(payload: Partial<Pick<ProviderProfile, 'businessName' | 'profileDescription' | 'experienceYears'>>) {
    const result = await apiClient.patch<{ provider: ProviderProfile }>('/providers/me', { body: payload });
    replaceWorkspace((current) => ({ ...current, provider: result.provider }));
    return result;
  },
  async createLocation(payload: Pick<Location, 'countryCode' | 'city' | 'district' | 'address'>) {
    const result = await apiClient.post<{ location: Location }>('/locations', { body: payload });
    replaceWorkspace((current) => ({
      ...current,
      locations: [...current.locations, result.location],
    }));
    return result;
  },
  async createService(payload: ServiceDraft) {
    const result = await apiClient.post<{ service: Service }>('/services', { body: payload });
    replaceWorkspace((current) => ({ ...current, services: [result.service, ...current.services] }));
    return result;
  },
  async updateService(id: string, payload: Partial<ServiceDraft>) {
    const result = await apiClient.patch<{ service: Service }>(`/services/${id}`, { body: payload });
    replaceWorkspace((current) => ({ ...current, services: current.services.map((item) => item.id === id ? result.service : item) }));
    return result;
  },
  async deactivateService(id: string) {
    const result = await apiClient.delete<{ service: Service }>(`/services/${id}`);
    replaceWorkspace((current) => ({ ...current, services: current.services.map((item) => item.id === id ? result.service : item) }));
    return result;
  },
  async createArea(providerId: string, locationId: string, radiusKm: number) {
    const result = await apiClient.post<{ serviceArea: ServiceArea }>(`/providers/${providerId}/service-areas`, { body: { locationId, radiusKm } });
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
