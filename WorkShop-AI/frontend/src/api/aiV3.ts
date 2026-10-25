import { aiRequest } from './aiRequest';
import { apiRequest, ApiError } from './client';
import { parseAiConversation, parseConversationPage, parseTurnResult } from './aiV3Protocol';
import type { CreateConversationInput, SubmitMessageInput } from '../types/aiV3';
import { isPricingAcceptanceEnvironment } from '../utils/pricingAcceptance';

const pathFor = (id: string) => `/ai-v3/conversations/${encodeURIComponent(id)}`;
async function verifyPricingAcceptance(signal?:AbortSignal){
  const verified=await apiRequest<{verified?:boolean;response_version?:string;customer_id?:string}>('/pricing-acceptance/verify',
    {method:'POST',body:'{}',signal,headers:{'X-Workshop-Pricing-Acceptance':'pricing-product-v2'}},true);
  if(verified.verified!==true||verified.response_version!=='pricing-product-v2'||typeof verified.customer_id!=='string'||!verified.customer_id)
    throw new ApiError('Open the approved Pricing test session before sending.',403,'PRICING_ACCEPTANCE_REQUIRED',undefined);
  return {customer_id:verified.customer_id,response_version:'pricing-product-v2' as const};
}
async function acceptanceContract(signal?:AbortSignal){
  let marker:string|null=null;
  try{marker=sessionStorage.getItem('workshop-ai.pricing.acceptance');}catch{/* Runtime HTML still requires verification. */}
  if(marker===null&&!isPricingAcceptanceEnvironment())return null;
  if(marker!==null&&marker!=='pricing-product-v2')throw new ApiError('Reopen the approved Pricing test session.',403,'PRICING_ACCEPTANCE_REQUIRED',undefined);
  await verifyPricingAcceptance(signal);
  return 'pricing-product-v2' as const;
}
export const aiV3Api = {
  verifyPricingAcceptance,
  async pricingCapabilities(signal?:AbortSignal) {
    const raw=await apiRequest<unknown>('/ai-v3/pricing-capabilities',{signal},true);
    const c=raw as {enabled?:unknown;response_version?:unknown;environment?:unknown};
    if(!c||c.enabled!==true||c.response_version!=='pricing-product-v2'
      ||!['synthetic_development_only','approved_pilot'].includes(c.environment as string))return null;
    return {enabled:true,response_version:'pricing-product-v2' as const,environment:c.environment as 'synthetic_development_only'|'approved_pilot'};
  },
  async create(input: CreateConversationInput, signal?: AbortSignal) {
    const body = { client_request_id: input.client_request_id, locale: input.locale ?? null, timezone: input.timezone ?? null };
    return parseAiConversation(await aiRequest(signal, activeSignal => apiRequest<unknown>('/ai-v3/conversations', { method: 'POST', body: JSON.stringify(body), signal: activeSignal }, true)));
  },
  async get(id: string, query: { cursor?: string; turn_id?: string; limit?: number } = {}, signal = new AbortController().signal) {
    const params = new URLSearchParams({ limit: String(query.limit ?? 100) });
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.turn_id) params.set('turn_id', query.turn_id);
    return parseConversationPage(await aiRequest(signal, activeSignal => apiRequest<unknown>(`${pathFor(id)}?${params}`, { signal: activeSignal }, true)));
  },
  async submit(id: string, input: SubmitMessageInput, signal?: AbortSignal) {
    const acceptance=await acceptanceContract(signal);
    if(acceptance&&input.pricing_response_version&&input.pricing_response_version!==acceptance)
      throw new ApiError('This test session requires Pricing v2.',403,'PRICING_ACCEPTANCE_REQUIRED',undefined);
    // Select allowed fields rather than serializing a caller's arbitrary object.
    const c = input.context;
    const context = c == null ? null : {
      ...(c.objective_change ? { objective_change: {
        action: c.objective_change.action, need_id: c.objective_change.need_id, description: c.objective_change.description,
      } } : {}),
      category_id: c.category_id, location: c.location == null ? c.location : {
        location_id: c.location.location_id, latitude: c.location.latitude, longitude: c.location.longitude,
        label: c.location.label, precision: c.location.precision,
      },
      budget_min_minor: c.budget_min_minor, budget_max_minor: c.budget_max_minor, currency: c.currency,
      starts_at: c.starts_at, ends_at: c.ends_at, timezone: c.timezone,
    };
    const selection=input.pricing_selection;
    if(selection&&(Object.keys(selection).length!==1||!['service_id','quote_id','package_id'].includes(Object.keys(selection)[0])))throw new Error('Invalid Pricing selection.');
    if(input.pricing_response_version!==undefined&&!['pricing-product-v1','pricing-product-v2'].includes(input.pricing_response_version))throw new Error('Unsupported Pricing contract.');
    const body = { client_request_id: input.client_request_id, expected_revision: input.expected_revision, text: input.text, context,
      ...(acceptance||input.pricing_response_version?{pricing_response_version:acceptance??input.pricing_response_version}:{}),
      ...(selection?{pricing_selection:{...selection}}:{}) };
    return parseTurnResult(await aiRequest(signal, activeSignal => apiRequest<unknown>(`${pathFor(id)}/messages`, { method: 'POST', body: JSON.stringify(body), signal: activeSignal,
      ...(acceptance?{headers:{'X-Workshop-Pricing-Acceptance':acceptance}}:{}) }, true)));
  },
  remove(id: string, signal?: AbortSignal) { return aiRequest(signal, activeSignal => apiRequest<void>(pathFor(id), { method: 'DELETE', signal: activeSignal }, true)); },
};
