import { aiRequest } from './aiRequest';
import { apiClient } from './client';
import { parseAiConversation, parseConversationPage, parseTurnResult } from './aiV3Protocol';
import type { CreateConversationInput, PricingCapability, PricingCapabilityResult, SubmitMessageInput } from '../types/aiV3';
const pathFor = (id: string) => `/ai-v3/conversations/${encodeURIComponent(id)}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function pricingCapability(value: unknown): PricingCapabilityResult {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { status: 'incompatible', capability: null };
  const capability = value as Record<string, unknown>;
  if (Object.keys(capability).some(key => !['enabled', 'response_version', 'environment'].includes(key))
    || typeof capability.enabled !== 'boolean'
    || !['synthetic_development_only', 'approved_pilot'].includes(capability.environment as string)) return { status: 'incompatible', capability: null };
  if (capability.enabled === false) return capability.response_version === 'pricing-product-v2'
    ? { status: 'not_admitted', capability: null }
    : { status: 'disabled', capability: null };
  if (capability.response_version !== 'pricing-product-v2') return { status: 'incompatible', capability: null };
  return { status: 'available', capability: capability as unknown as PricingCapability };
}
export const aiV3Api = {
  async pricingCapabilities(signal?: AbortSignal) {
    return pricingCapability(await aiRequest(signal, activeSignal => apiClient.getFresh<unknown>('/ai-v3/pricing-capabilities', { signal: activeSignal })));
  },
  async create(input: CreateConversationInput, signal?: AbortSignal) {
    const body = { client_request_id: input.client_request_id, locale: input.locale ?? null, timezone: input.timezone ?? null };
    return parseAiConversation(await aiRequest(signal, activeSignal => apiClient.post<unknown>('/ai-v3/conversations', { body, signal: activeSignal })));
  },
  async get(id: string, query: { cursor?: string; turn_id?: string; limit?: number } = {}, signal?: AbortSignal) {
    return parseConversationPage(await aiRequest(signal, activeSignal => apiClient.getFresh<unknown>(pathFor(id), { query: { ...query, limit: query.limit ?? 100 }, signal: activeSignal })));
  },
  async submit(id: string, input: SubmitMessageInput, signal?: AbortSignal) {
    const c = input.context;
    const context = c == null ? null : {
      objective_change: c.objective_change == null ? c.objective_change : {
        action: c.objective_change.action, need_id: c.objective_change.need_id, description: c.objective_change.description,
      },
      category_id: c.category_id, location: c.location == null ? c.location : {
        location_id: c.location.location_id, latitude: c.location.latitude, longitude: c.location.longitude,
        label: c.location.label, precision: c.location.precision,
      },
      budget_min_minor: c.budget_min_minor, budget_max_minor: c.budget_max_minor, currency: c.currency,
      starts_at: c.starts_at, ends_at: c.ends_at, timezone: c.timezone,
    };
    const selection = input.pricing_selection;
    if (selection) {
      const keys = Object.keys(selection);
      if (keys.length !== 1 || !['service_id', 'quote_id', 'package_id'].includes(keys[0])) throw new Error('Invalid Pricing selection.');
      const value = (selection as unknown as Record<string, unknown>)[keys[0]];
      if (typeof value !== 'string' || (keys[0] === 'package_id' ? value.length < 1 || value.length > 80 : !UUID.test(value))) throw new Error('Invalid Pricing selection.');
    }
    if (input.pricing_response_version !== undefined && !['pricing-product-v1', 'pricing-product-v2'].includes(input.pricing_response_version)) {
      throw new Error('Unsupported Pricing contract.');
    }
    const body = { client_request_id: input.client_request_id, expected_revision: input.expected_revision, text: input.text, context,
      ...(input.pricing_response_version ? { pricing_response_version: input.pricing_response_version } : {}),
      ...(selection ? { pricing_selection: { ...selection } } : {}) };
    return parseTurnResult(await aiRequest(signal, activeSignal => apiClient.post<unknown>(`${pathFor(id)}/messages`, { body, signal: activeSignal })));
  },
  remove(id: string, signal?: AbortSignal) { return aiRequest(signal, activeSignal => apiClient.delete<void>(pathFor(id), { signal: activeSignal })); },
};
