import { beforeEach, expect, it, vi } from 'vitest';
import { apiRequest } from './client';
import { aiV3Api } from './aiV3';
import { conversation, conversationId, page, turn, turnId } from '../test/aiV3Fixtures';
import type { SubmitMessageInput } from '../types/aiV3';

it.each([{quote_id:'00000000-0000-4000-8000-000000001b5a'},{package_id:'synthetic.standard-job'}])('preserves Pricing selection and v2 contract in the authenticated HTTP payload',async selection=>{
 vi.mocked(apiRequest).mockResolvedValue({data:turn()});
 const input:SubmitMessageInput={client_request_id:turnId,expected_revision:7,text:'Compare local listing prices',context:null,
  pricing_selection:selection,pricing_response_version:'pricing-product-v2'};
 await aiV3Api.submit(conversationId,input);
 expect(JSON.parse(vi.mocked(apiRequest).mock.calls[0][1]!.body as string)).toEqual(input);
});
it('rejects multiple source selectors instead of silently choosing one',async()=>{
 const input={client_request_id:turnId,expected_revision:7,text:'Compare',pricing_selection:{quote_id:turnId,package_id:'other'}};
 await expect(aiV3Api.submit(conversationId,input as unknown as SubmitMessageInput)).rejects.toThrow('Invalid Pricing selection');
 expect(apiRequest).not.toHaveBeenCalled();
});
it('keeps disabled and unsupported Pricing capabilities unavailable',async()=>{
 vi.mocked(apiRequest).mockResolvedValue({enabled:false,response_version:'pricing-product-v1',environment:'synthetic_development_only'});
 expect(await aiV3Api.pricingCapabilities()).toBeNull();
 vi.mocked(apiRequest).mockResolvedValue({enabled:true,response_version:'pricing-product-v2',environment:'synthetic_development_only'});
 expect(await aiV3Api.pricingCapabilities()).toEqual({enabled:true,response_version:'pricing-product-v2',environment:'synthetic_development_only'});
});

vi.mock('./client', async importOriginal => ({ ...await importOriginal<typeof import('./client')>(), apiRequest: vi.fn() }));
beforeEach(() => { vi.resetAllMocks(); sessionStorage.removeItem('workshop-ai.pricing.acceptance'); document.querySelector('meta[name="workshop-ai-pricing-acceptance"]')?.remove(); });
it('runtime HTML enforces preflight without a tab marker on reload or direct navigation',async()=>{
 const meta=document.createElement('meta');meta.name='workshop-ai-pricing-acceptance';meta.content='pricing-product-v2';document.head.append(meta);
 vi.mocked(apiRequest).mockResolvedValueOnce({verified:true,customer_id:'approved',response_version:'pricing-product-v2'}).mockResolvedValueOnce({data:turn()});
 await aiV3Api.submit(conversationId,{client_request_id:turnId,expected_revision:7,text:'Price?'});
 expect(vi.mocked(apiRequest).mock.calls[0][0]).toBe('/pricing-acceptance/verify');
 expect(JSON.parse(vi.mocked(apiRequest).mock.calls[1][1]!.body as string).pricing_response_version).toBe('pricing-product-v2');
 vi.mocked(apiRequest).mockClear().mockRejectedValue(new Error('Wrong acceptance account'));
 await expect(aiV3Api.submit(conversationId,{client_request_id:turnId,expected_revision:7,text:'Price?'})).rejects.toThrow('Wrong acceptance account');
 expect(apiRequest).toHaveBeenCalledTimes(1);
});
it('verifies explicit acceptance and supplies v2 before the capability hook finishes',async()=>{
 sessionStorage.setItem('workshop-ai.pricing.acceptance','pricing-product-v2');
 vi.mocked(apiRequest).mockResolvedValueOnce({verified:true,customer_id:'approved',response_version:'pricing-product-v2'}).mockResolvedValueOnce({data:turn()});
 await aiV3Api.submit(conversationId,{client_request_id:turnId,expected_revision:7,text:'How much does a plumber charge?',context:null});
 expect(vi.mocked(apiRequest).mock.calls[0][0]).toBe('/pricing-acceptance/verify');
 const options=vi.mocked(apiRequest).mock.calls[1][1]!;
 expect(JSON.parse(options.body as string).pricing_response_version).toBe('pricing-product-v2');
 expect(options.headers).toEqual({'X-Workshop-Pricing-Acceptance':'pricing-product-v2'});
});
it('a wrong-account acceptance preflight never submits a model turn',async()=>{
 sessionStorage.setItem('workshop-ai.pricing.acceptance','pricing-product-v2');
 vi.mocked(apiRequest).mockRejectedValue(new Error('Open the approved Pricing test session before sending.'));
 await expect(aiV3Api.submit(conversationId,{client_request_id:turnId,expected_revision:0,text:'Price?'})).rejects.toThrow('approved Pricing test session');
 expect(apiRequest).toHaveBeenCalledTimes(1);expect(vi.mocked(apiRequest).mock.calls[0][0]).toBe('/pricing-acceptance/verify');
});
it('invalid acceptance capability cannot silently downgrade to six tools',async()=>{
 sessionStorage.setItem('workshop-ai.pricing.acceptance','pricing-product-v2');
 vi.mocked(apiRequest).mockResolvedValue({verified:false,response_version:'pricing-product-v1'});
 await expect(aiV3Api.submit(conversationId,{client_request_id:turnId,expected_revision:0,text:'Price?'})).rejects.toMatchObject({status:403,code:'PRICING_ACCEPTANCE_REQUIRED'});
 expect(apiRequest).toHaveBeenCalledTimes(1);
});
it('serializes only the optional explicit user-owned objective operation and preserves its request identity', async () => {
  vi.mocked(apiRequest).mockResolvedValue({ data: turn() });
  const input: SubmitMessageInput = { client_request_id: turnId, expected_revision: 7, text: 'repair a kitchen tap',
    context: { objective_change: { action: 'replace', need_id: 'basic_service', description: 'repair a kitchen tap' } } };
  await aiV3Api.submit(conversationId, input);
  const body = JSON.parse(vi.mocked(apiRequest).mock.calls[0][1]!.body as string);
  expect(body).toEqual(input);
  expect(body.context.objective_change).toEqual(input.context!.objective_change);
});
it('authenticates creation and unwraps data without sending caller-owned state', async () => {
  vi.mocked(apiRequest).mockResolvedValue({ data: conversation });
  const input = { client_request_id: crypto.randomUUID(), locale: 'en-AU', user_id: 'forged', history: [] };
  expect(await aiV3Api.create(input)).toEqual(conversation);
  expect(apiRequest).toHaveBeenCalledWith('/ai-v3/conversations', expect.objectContaining({ method: 'POST' }), true);
  expect(JSON.parse(vi.mocked(apiRequest).mock.calls[0][1]!.body as string)).toEqual({ client_request_id: input.client_request_id, locale: 'en-AU', timezone: null });
});
it('authenticates fresh reads with cursor and turn filter and unwraps the page', async () => {
  const signal = new AbortController().signal; vi.mocked(apiRequest).mockResolvedValue({ data: page() });
  expect(await aiV3Api.get(conversationId, { cursor: '2', turn_id: turnId }, signal)).toEqual(page());
  expect(apiRequest).toHaveBeenCalledWith(expect.stringContaining(`turn_id=${turnId}`), { signal: expect.any(AbortSignal) }, true);
  // Main wraps the caller signal with its bounded timeout controller.
  expect(vi.mocked(apiRequest).mock.calls[0][1]?.signal?.aborted).toBe(false);
  await aiV3Api.get(conversationId); expect(vi.mocked(apiRequest).mock.calls[1][1]?.signal).toBeInstanceOf(AbortSignal);
});
it.each(['completed','processing'] as const)('unwraps a 200/202 %s result with the exact submit payload', async status => {
  const result = { ...turn(), status, response: status === 'processing' ? null : turn().response };
  vi.mocked(apiRequest).mockResolvedValue({ data: result });
  const input = { client_request_id: crypto.randomUUID(), expected_revision: 7, text: 'Tap', context: { location: { latitude: 41, longitude: 29, label: 'Istanbul', precision: 'area_centre', secret: true }, task_state: {} }, user_id: 'forged', history: [], task_state: {} };
  expect(await aiV3Api.submit(conversationId, input as SubmitMessageInput)).toEqual(result);
  const body = JSON.parse(vi.mocked(apiRequest).mock.calls[0][1]!.body as string);
  expect(body).toEqual({ client_request_id: input.client_request_id, expected_revision: 7, text: 'Tap', context: { location: { latitude: 41, longitude: 29, label: 'Istanbul', precision: 'area_centre' } } });
  expect(apiRequest).toHaveBeenCalledWith(`/ai-v3/conversations/${conversationId}/messages`, expect.objectContaining({ method: 'POST' }), true);
});
it('deletes with authentication and accepts 204 without an envelope', async () => {
  vi.mocked(apiRequest).mockResolvedValue(undefined); expect(await aiV3Api.remove(conversationId)).toBeUndefined();
  expect(apiRequest).toHaveBeenCalledWith(`/ai-v3/conversations/${conversationId}`, expect.objectContaining({ method: 'DELETE' }), true);
});
it('propagates backend failures instead of falling back', async () => {
  const error = new Error('Unavailable'); vi.mocked(apiRequest).mockRejectedValue(error);
  await expect(aiV3Api.get(conversationId)).rejects.toBe(error);
});
