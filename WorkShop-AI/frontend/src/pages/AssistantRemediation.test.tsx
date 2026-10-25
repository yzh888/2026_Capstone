import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { aiV3Api } from '../api/aiV3';
import { userMessageText } from '../utils/errors';
import { AiV3ProtocolError } from '../api/aiV3Protocol';
import { clearApiCache, configureTokenStore } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useAiConversation } from '../hooks/useAiConversation';
import { clarification, conversation, conversationId, grounded, page, recommendation, turn, turnId } from '../test/aiV3Fixtures';
import { AssistantPage } from './AssistantPage';
import { SearchPage } from './SearchPage';
import App from '../App';

it.each([undefined,conversationId])('registers the real protected customer Assistant route (%s)',async id=>{
 vi.mocked(useAuth).mockReturnValue({user:{id:'customer',roles:['customer']},isAuthenticated:true,isLoading:false} as ReturnType<typeof useAuth>);
 render(<MemoryRouter initialEntries={['/customer/assistant'+(id?'/'+id:'')]}><App/></MemoryRouter>);
 expect(await screen.findByRole('heading',{name:/^AI Assistant$/})).toBeInTheDocument();
 expect(screen.getByRole('textbox',{name:'Your service request or reply'})).toBeInTheDocument();
});

it('sends an explicitly selected owned quotation through the real HTTP serializer after server capability approval',async()=>{
 const quoteId='00000000-0000-4000-8000-000000001b5a',categoryId='00000000-0000-4000-8000-000000000001',locationId='00000000-0000-4000-8000-000000001f44';
 let postCount=0;
 fetchMock.mockImplementation(async(url,init)=>{
  const path=String(url);
  if(path.includes('/pricing-capabilities'))return new Response(JSON.stringify({enabled:true,response_version:'pricing-product-v2',environment:'synthetic_development_only'}),{status:200});
  if(path.includes('/locations'))return new Response(JSON.stringify({locations:[],pagination:{page:1,limit:50,total:0,totalPages:0}}),{status:200});
  if(init?.method==='POST'&&path.endsWith('/messages')){if(++postCount===1)throw new TypeError('Synthetic uncertain delivery');return json(turn());}
  return json(page());
 });
 render(<MemoryRouter initialEntries={[{pathname:`/customer/assistant/${conversationId}`,state:{
  pricingSelection:{quote_id:quoteId},pricingContext:{category_id:categoryId,location:{location_id:locationId,precision:'area_centre'}},
 }}]}><Routes><Route path="/customer/assistant/:conversationId?" element={<AssistantPage/>}/></Routes></MemoryRouter>);
 await screen.findByRole('region',{name:'Synthetic Pricing development'});
 await waitFor(()=>expect(screen.getByRole('textbox',{name:'Your service request or reply'})).toBeEnabled());
 fireEvent.change(screen.getByRole('textbox',{name:'Your service request or reply'}),{target:{value:'Is the quote I received higher than comparable local listings?'}});
 expect(screen.getByRole('button',{name:'Send to AI'})).toBeEnabled();
 fireEvent.click(screen.getByRole('button',{name:'Send to AI'}));
 await waitFor(()=>expect(fetchMock.mock.calls.some(([u,i])=>String(u).endsWith('/messages')&&i?.method==='POST')).toBe(true));
 const post=fetchMock.mock.calls.find(([u,i])=>String(u).endsWith('/messages')&&i?.method==='POST')!;
 const payload=JSON.parse(post[1]!.body as string);
 expect(payload.pricing_selection).toEqual({quote_id:quoteId});expect(payload.pricing_response_version).toBe('pricing-product-v2');
 expect(payload.context).toMatchObject({category_id:categoryId,location:{location_id:locationId,precision:'area_centre'}});
 expect(payload).not.toHaveProperty('amount_minor');
 fireEvent.click(await screen.findByRole('button',{name:'Retry same request'}));
 await waitFor(()=>expect(postCount).toBe(2));
 const posts=fetchMock.mock.calls.filter(([u,i])=>String(u).endsWith('/messages')&&i?.method==='POST');
 expect(JSON.parse(posts[1][1]!.body as string)).toEqual(payload);
});

it('hands an owned quotation to the original Search composer using the real HTTP serializer',async()=>{
 const quoteId='00000000-0000-4000-8000-000000001b5a',categoryId='00000000-0000-4000-8000-000000000001',locationId='00000000-0000-4000-8000-000000001f44';
 fetchMock.mockImplementation(async(url,init)=>{
  const path=String(url);
  if(path.includes('/pricing-capabilities'))return new Response(JSON.stringify({enabled:true,response_version:'pricing-product-v2',environment:'synthetic_development_only'}),{status:200});
  if(path.includes('/categories'))return new Response(JSON.stringify({categories:[]}),{status:200});
  if(path.includes('/locations'))return new Response(JSON.stringify({locations:[],pagination:{page:1,limit:50,total:0,totalPages:0}}),{status:200});
  if(init?.method==='POST')return json(path.endsWith('/messages')?turn():conversation);
  return json(page());
 });
 render(<MemoryRouter initialEntries={[{pathname:'/customer/search',state:{
  assistantDraft:'Is the quote I received higher than comparable local listings?',
  pricingSelection:{quote_id:quoteId},pricingContext:{category_id:categoryId,location:{location_id:locationId,precision:'area_centre'}},
 }}]}><Routes><Route path="/customer/search" element={<SearchPage/>}/></Routes></MemoryRouter>);
 await screen.findByText(/Synthetic Pricing available in this V3 conversation/);
 expect(fetchMock.mock.calls.filter(([,i])=>i?.method==='POST')).toHaveLength(0);
 fireEvent.click(screen.getByRole('button',{name:/^Search$/}));
 await waitFor(()=>expect(fetchMock.mock.calls.some(([u,i])=>String(u).endsWith('/messages')&&i?.method==='POST')).toBe(true));
 const post=fetchMock.mock.calls.find(([u,i])=>String(u).endsWith('/messages')&&i?.method==='POST')!;
 const payload=JSON.parse(post[1]!.body as string);
 expect(payload.pricing_selection).toEqual({quote_id:quoteId});expect(payload.pricing_response_version).toBe('pricing-product-v2');
 expect(payload.context).toMatchObject({category_id:categoryId,location:{location_id:locationId,precision:'area_centre'}});
 expect(payload).not.toHaveProperty('amount_minor');
 expect(screen.queryByRole('heading',{name:/^AI Assistant$/})).not.toBeInTheDocument();
});

it.each([true,false])('Search preserves the broad price question and negotiates Pricing only for an enrolled account (%s)',async enrolled=>{
 fetchMock.mockImplementation(async(url,init)=>{
  const path=String(url);
  if(path.includes('/pricing-capabilities'))return new Response(JSON.stringify({enabled:enrolled,response_version:'pricing-product-v2',environment:'synthetic_development_only'}),{status:200});
  if(path.includes('/categories'))return new Response(JSON.stringify({categories:[]}),{status:200});
  if(path.includes('/locations'))return new Response(JSON.stringify({locations:[],pagination:{page:1,limit:50,total:0,totalPages:0}}),{status:200});
  if(init?.method==='POST')return json(path.endsWith('/messages')?turn():conversation);
  return json(page());
 });
 render(<MemoryRouter initialEntries={['/customer/search']}><Routes><Route path="/customer/search" element={<SearchPage/>}/></Routes></MemoryRouter>);
 if(enrolled)await screen.findByText(/Synthetic Pricing available in this V3 conversation/);
 else await waitFor(()=>expect(fetchMock.mock.calls.some(([url])=>String(url).includes('/pricing-capabilities'))).toBe(true));
 const text='How much does a plumber usually charge in Synthetic City?';
 fireEvent.change(screen.getByLabelText('What can we help with?'),{target:{value:text}});
 fireEvent.click(screen.getByRole('button',{name:/^Search$/}));
 await waitFor(()=>expect(fetchMock.mock.calls.some(([url,init])=>String(url).endsWith('/messages')&&init?.method==='POST')).toBe(true));
 const post=fetchMock.mock.calls.find(([url,init])=>String(url).endsWith('/messages')&&init?.method==='POST')!;
 const payload=JSON.parse(post[1]!.body as string);
 expect(payload.text).toBe(text);
 expect(payload.pricing_response_version).toBe(enrolled?'pricing-product-v2':undefined);
 expect(payload).not.toHaveProperty('pricing_selection');
});


vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
const fetchMock = vi.fn<typeof fetch>();
const json = (value: unknown, status = 200) => new Response(JSON.stringify({ data: value }), { status });
const conflict = (status = 409, admitted = false) => new Response(JSON.stringify({ error: { code: 'STATE_CONFLICT', message: 'Conversation changed.', ...(admitted ? { details: { conversation_id: conversationId, turn_id: turnId } } : {}) } }), { status });
function deferred<T>() { let resolve!: (value: T) => void; return { promise: new Promise<T>(r => { resolve = r; }), resolve }; }
function mount() { return render(<MemoryRouter initialEntries={[`/customer/assistant/${conversationId}`]}><Routes><Route path="/customer/assistant/:conversationId?" element={<AssistantPage />} /></Routes></MemoryRouter>); }
beforeEach(() => {
  clearApiCache(); fetchMock.mockReset();
  configureTokenStore({ getAccessToken: () => 'synthetic-access', getRefreshToken: () => null, setSession: vi.fn(), clear: vi.fn() });
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  fetchMock.mockImplementation(async url => String(url).includes('/locations')
    ? new Response(JSON.stringify({ locations: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 0 } }), { status: 200 }) : json(page()));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('rejects unchecked malformed 2xx DTOs through the real shared client and V3 boundary', async () => {
  const { task_state: _missing, ...invalid } = page(); fetchMock.mockResolvedValueOnce(json(invalid));
  await expect(aiV3Api.get(conversationId)).rejects.toBeInstanceOf(AiV3ProtocolError);
});
it.each(['missing task', 'missing rating', 'malformed rationale', 'malformed caveat'])('contains %s before rendering and preserves safe recovery/manual browsing', async kind => {
  const value = structuredClone(page(grounded())) as unknown as Record<string, unknown>;
  if (kind === 'missing task') delete value.task_state;
  else {
    const message = (value.messages as { response: { recommendations: Record<string, unknown>[] } }[])[1];
    if (kind === 'missing rating') delete message.response.recommendations[0].rating;
    if (kind === 'malformed rationale') message.response.recommendations[0].rationales = [{ text: 'PRIVATE-MALFORMED-PAYLOAD' }];
    if (kind === 'malformed caveat') message.response.recommendations[0].caveats = [{ message: 'PRIVATE-MALFORMED-PAYLOAD' }];
  }
  value.private_payload = 'PRIVATE-MALFORMED-PAYLOAD';
  // Keep the reproduction focused on the missing required field, not an extra root key.
  delete value.private_payload;
  fetchMock.mockImplementation(async url => String(url).includes('/locations')
    ? new Response(JSON.stringify({ locations: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 0 } }), { status: 200 }) : json(value));
  const log = vi.spyOn(console, 'error'); mount();
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be displayed safely');
  expect(screen.getByRole('link', { name: 'Browse services manually' })).toHaveAttribute('href', '/customer/search');
  expect(screen.getByRole('button', { name: 'Reload saved conversation' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Send to AI' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'View details' })).toBeNull();
  expect(screen.queryByText('PRIVATE-MALFORMED-PAYLOAD')).toBeNull(); expect(log).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.every(([url]) => String(url).includes('/ai-v3/') || String(url).includes('/locations'))).toBe(true);
});
it('accepts nullable availability/average and renders a legitimate no-ratings card', async () => {
  const card = { ...recommendation(), availability: null };
  fetchMock.mockImplementation(async url => String(url).includes('/locations')
    ? new Response(JSON.stringify({ locations: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 0 } }), { status: 200 }) : json(page(grounded([card]))));
  mount(); expect(await screen.findByText('No ratings yet')).toBeInTheDocument();
  expect(screen.getByText('₺9,007,199,254,740,993.01')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});
it('a malformed submit preserves draft and exact receipt without automatic POST retry', async () => {
  fetchMock.mockResolvedValueOnce(json(page()));
  const { result } = renderHook(() => useAiConversation(conversationId)); await waitFor(() => expect(result.current.canSend).toBe(true));
  fetchMock.mockResolvedValueOnce(json({ ...turn(), response: {} }));
  await act(async () => result.current.send('Private draft'));
  expect(result.current.phase).toBe('uncertain'); expect(result.current.canRetry).toBe(true); expect(result.current.draft).toBe('Private draft');
  expect((result.current.notice ? userMessageText(result.current.notice) : '')).toContain('could not be displayed safely');
  const before = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/messages')); expect(before).toHaveLength(1);
  fetchMock.mockResolvedValueOnce(json(turn(clarification)));
  await act(async () => result.current.retry());
  const after = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/messages'));
  expect(after).toHaveLength(2); expect(after[1][1]?.body).toBe(before[0][1]?.body);
});
function savedRevision(revision: number) {
  const saved = page();
  // A real GET keeps the public task revision equal to state_revision.
  return { ...saved, state_revision: revision, task_state: { ...saved.task_state,
    metadata: { ...saved.task_state.metadata, revision } } };
}
it('reports conflict recovery success only after a fresh read supplies revision 8', async () => {
  fetchMock.mockResolvedValueOnce(json(page())); const { result } = renderHook(() => useAiConversation(conversationId));
  await waitFor(() => expect(result.current.canSend).toBe(true)); const fresh = deferred<Response>();
  fetchMock.mockResolvedValueOnce(conflict()).mockReturnValueOnce(fresh.promise);
  let flight!: Promise<void>; await act(async () => { await result.current.send('Drain'); });
  await act(async () => { flight=result.current.reload(); });
  expect((result.current.notice ? userMessageText(result.current.notice) : '')).not.toContain('has been reloaded'); expect(result.current.canSend).toBe(false);
  expect(result.current.freshness).toBe('unconfirmed'); expect(result.current.conversation?.state_revision).toBe(7);
  fresh.resolve(json(savedRevision(8))); await act(async () => flight);
  expect(result.current.notice).toBeNull(); expect(result.current.conversation?.state_revision).toBe(8);
  expect(result.current.freshness).toBe('confirmed'); expect(result.current.canSend).toBe(true);
  expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/messages'))).toHaveLength(1);
});
it('blocks stale new sends/replays, retains draft/receipt, and recovers explicitly without a new UUID', async () => {
  const uuid = vi.spyOn(crypto, 'randomUUID');
  fetchMock.mockResolvedValueOnce(json(page())); const { result } = renderHook(() => useAiConversation(conversationId));
  await waitFor(() => expect(result.current.canSend).toBe(true));
  fetchMock.mockResolvedValueOnce(conflict()).mockRejectedValueOnce(new TypeError('lost recovery'));
  await act(async () => result.current.send('Drain'));
  await act(async () => result.current.reload());
  expect((result.current.notice ? userMessageText(result.current.notice) : '')).not.toContain('has been reloaded'); expect(result.current.notice).not.toBeNull();
  expect(result.current.freshness).toBe('unconfirmed'); expect(result.current.canSend).toBe(false); expect(result.current.canRetry).toBe(false);
  expect(result.current.conversation?.state_revision).toBe(7); expect(result.current.draft).toBe('Drain');
  const receipt = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/messages'))![1]!.body;
  await act(async () => { await result.current.send('Unsafe new turn'); await result.current.retry(); });
  expect(uuid).toHaveBeenCalledTimes(1); expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/messages'))).toHaveLength(1);
  fetchMock.mockResolvedValueOnce(json(savedRevision(8))); await act(async () => result.current.reload());
  expect(result.current.canSend).toBe(true); expect(result.current.freshness).toBe('confirmed'); expect(result.current.conversation?.state_revision).toBe(8);
  expect(result.current.draft).toBe('Drain'); expect(result.current.notice).toBeNull(); expect(uuid).toHaveBeenCalledTimes(1);
  fetchMock.mockResolvedValueOnce(json(turn())); await act(async () => result.current.send('Explicit new turn'));
  const posts = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/messages'));
  expect(JSON.parse(posts[1][1]!.body as string)).toMatchObject({ text: 'Explicit new turn', expected_revision: 8 });
  expect(JSON.parse(posts[1][1]!.body as string).client_request_id).not.toBe(JSON.parse(receipt as string).client_request_id);
});
it('shows unconfirmed history and an explicit recovery action while disabling the composer', async () => {
  mount(); await screen.findByRole('button', { name: 'Tap' });
  fetchMock.mockResolvedValueOnce(conflict()).mockRejectedValueOnce(new TypeError('lost recovery'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Your service request or reply' }), { target: { value: 'Drain' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send to AI' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Reload saved state');
  fireEvent.click(screen.getByRole('button',{name:'Reload saved conversation'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Reload saved conversation'})).toBeEnabled());
  expect(screen.getByText(/Previously loaded history is unconfirmed/)).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your service request or reply' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reload saved conversation' })).toBeEnabled();
  fetchMock.mockResolvedValueOnce(json(savedRevision(8))); fireEvent.click(screen.getByRole('button', { name: 'Reload saved conversation' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send to AI' })).toBeEnabled());
  expect(screen.queryByText(/Previously loaded history is unconfirmed/)).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Your service request or reply' })).toHaveValue('Drain');
});
it('a second failed or malformed recovery remains blocked until a complete fresh read', async () => {
  fetchMock.mockResolvedValueOnce(json(page())); const { result } = renderHook(() => useAiConversation(conversationId));
  await waitFor(() => expect(result.current.canSend).toBe(true));
  fetchMock.mockResolvedValueOnce(conflict()).mockRejectedValueOnce(new TypeError('lost recovery')); await act(async () => result.current.send('Drain'));
  await act(async () => result.current.reload());
  fetchMock.mockResolvedValueOnce(json({ id: conversationId, state_revision: 8 })); await act(async () => result.current.reload());
  expect(result.current.freshness).toBe('unconfirmed'); expect(result.current.canSend).toBe(false); expect(result.current.conversation?.state_revision).toBe(7);
  expect((result.current.notice ? userMessageText(result.current.notice) : '')).not.toContain('has been reloaded');
});
it('admitted 503 conflict still recovers its saved failed turn without replay', async () => {
  fetchMock.mockResolvedValueOnce(json(page())); const { result } = renderHook(() => useAiConversation(conversationId));
  await waitFor(() => expect(result.current.canSend).toBe(true));
  fetchMock.mockResolvedValueOnce(conflict(503, true)).mockResolvedValueOnce(json(page(undefined, 'failed')));
  await act(async () => result.current.send('Drain'));
  expect(result.current.turn?.status).toBe('processing'); await act(async()=>result.current.reload());
  expect(result.current.turn?.status).toBe('failed'); expect(result.current.canRetry).toBe(false); expect(result.current.canSend).toBe(true);
  expect((result.current.notice ? userMessageText(result.current.notice) : '')).toContain('did not complete'); expect((result.current.notice ? userMessageText(result.current.notice) : '')).not.toContain('has been reloaded');
  expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/messages'))).toHaveLength(1);
});
