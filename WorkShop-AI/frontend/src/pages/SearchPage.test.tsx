import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { categoriesApi } from '../api/categories';
import { SearchPage } from './SearchPage';
import { Layout } from '../components/Layout';
import { useAuth } from '../auth/AuthContext';
import { aiV3Api } from '../api/aiV3';
import { ApiError } from '../api/client';
import { locationSuggestionsApi } from '../api/locationSuggestions';
import { serviceRequestsApi } from '../api/serviceRequests';
import { conversation, conversationId, grounded, page, recommendation, turn, turnId } from '../test/aiV3Fixtures';
import type { ConversationPage, TurnResult } from '../types/aiV3';
import { syntheticExtendedPricingResponse } from '../test/pricingFunctionalFixture';
import { locationsApi } from '../api/locations';


const bookingLocation = {
  id: 'place-db',
  countryCode: 'TR',
  city: 'Istanbul',
  district: 'Kadikoy',
  address: null,
  latitude: 41,
  longitude: 29,
};

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/aiV3', () => ({ aiV3Api: { create: vi.fn(), get: vi.fn(), submit: vi.fn(), remove: vi.fn(), pricingCapabilities: vi.fn(), verifyPricingAcceptance: vi.fn() } }));
vi.mock('../api/categories', () => ({ categoriesApi: { list: vi.fn() } }));
vi.mock('../api/locations', () => ({
  locationsApi: {
    list: vi.fn(),
    resolve: vi.fn(),
  },
}));

vi.mock('../api/locationSuggestions', () => ({ locationSuggestionsApi: { list: vi.fn() } }));
vi.mock('../api/serviceRequests', () => ({ serviceRequestsApi: { create: vi.fn(), uploadAttachment: vi.fn() } }));
vi.mock('../api/support', () => ({
  supportApi: {
    unreadMessageNotifications: async () => [], customerActivityNotifications: async () => [],
    providerUnreadMessageNotifications: async () => [], providerActivityNotifications: async () => ({ requests: [], bookings: [] }),
  }
}));



vi.mock('../api/recommendations', () => ({ recommendationApi: { recommend: vi.fn(), guide: vi.fn(), preview: vi.fn() } }));
import { recommendationApi } from '../api/recommendations';

const user = userEvent.setup;
const auth = (id: string | null = 'customer-a') => ({ user: id ? { id, roles: ['customer'], displayName: id } : null, isLoading: false, isAuthenticated: Boolean(id), logout: vi.fn() }) as unknown as ReturnType<typeof useAuth>;
function Position() { const location = useLocation(); return <output data-testid="url">{location.pathname}{location.search}</output>; }
function Harness({ url = '/customer/search' }: { url?: string }) {
  return <MemoryRouter initialEntries={[url]}><Position /><Routes><Route element={<Layout workspace="customer" />}>
    <Route path="/customer/search" element={<SearchPage />} />
    <Route path="/customer/search/results" element={<p>Existing manual results</p>} />
    <Route path="/customer/requests/:id" element={<p>Saved marketplace request</p>} />
    <Route path="/customer/messages/new" element={<p>Marketplace messages</p>} />
  </Route></Routes></MemoryRouter>;
}
function mount(url?: string) { return render(<Harness url={url} />); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
async function first(text = 'The sink leaks') {
  const u = user(); await u.type(screen.getByLabelText('What can we help with?'), text); await u.click(screen.getByRole('button', { name: 'Search' })); return u;
}
beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();

  vi.mocked(useAuth).mockReturnValue(auth());

  vi.mocked(categoriesApi.list).mockResolvedValue({
    categories: [{
      id: 'category-cleaning',
      name: 'Cleaning',
      slug: 'cleaning',
    }],
  } as Awaited<ReturnType<typeof categoriesApi.list>>);

  vi.mocked(locationsApi.list).mockResolvedValue({
    locations: [bookingLocation],
    pagination: {
      page: 1,
      limit: 100,
      total: 1,
      totalPages: 1,
    },
  });

  vi.mocked(locationsApi.resolve).mockResolvedValue({
    location: bookingLocation,
    created: false,
  });

  vi.mocked(aiV3Api.pricingCapabilities).mockResolvedValue(null);
  vi.mocked(aiV3Api.create).mockResolvedValue(conversation);
  vi.mocked(aiV3Api.submit).mockResolvedValue(turn());
  vi.mocked(aiV3Api.get).mockResolvedValue(page());

  vi.mocked(locationSuggestionsApi.list).mockResolvedValue({
    suggestions: [{
      placeId: 'external-place-123',
      label: 'Kadikoy, Istanbul',
      mainText: 'Kadikoy',
      secondaryText: 'Istanbul',
      latitude: 41,
      longitude: 29,
      resultType: 'suburb',
      selectionToken: 'token-kadikoy',
    }],
  });

  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: vi.fn(() => 'blob:synthetic-photo'),
      revokeObjectURL: vi.fn(),
    }),
  );
});
afterEach(async () => { cleanup(); document.querySelector('meta[name="workshop-ai-pricing-acceptance"]')?.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); await i18n.changeLanguage('en'); });

function acceptanceRuntime() { const meta = document.createElement('meta'); meta.name = 'workshop-ai-pricing-acceptance'; meta.content = 'pricing-product-v2'; document.head.append(meta); }
it('keeps original Search disabled until current acceptance identity is verified without a tab marker', async () => {
  acceptanceRuntime(); const ready = deferred<{ customer_id: string; response_version: 'pricing-product-v2' }>();
  vi.mocked(aiV3Api.verifyPricingAcceptance).mockReturnValue(ready.promise);
  mount(); await user().type(screen.getByLabelText('What can we help with?'), 'Price?');
  expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
  fireEvent.submit(screen.getByRole('button', { name: 'Search' }).closest('form')!);
  expect(aiV3Api.create).not.toHaveBeenCalled(); expect(aiV3Api.submit).not.toHaveBeenCalled();
  await act(async () => ready.resolve({ customer_id: 'customer-a', response_version: 'pricing-product-v2' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled());
});
it('shows a small actionable acceptance error and blocks submission for another account', async () => {
  acceptanceRuntime(); vi.mocked(aiV3Api.verifyPricingAcceptance).mockRejectedValue(new Error('Wrong account'));
  mount(); expect(await screen.findByRole('link', { name: 'Open test session' })).toHaveAttribute('href', '/acceptance');
  expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
  fireEvent.submit(screen.getByRole('button', { name: 'Search' }).closest('form')!);
  expect(aiV3Api.create).not.toHaveBeenCalled(); expect(aiV3Api.submit).not.toHaveBeenCalled();
});
it('verifies again for resumed conversations, remounts and window focus', async () => {
  acceptanceRuntime(); vi.mocked(aiV3Api.verifyPricingAcceptance).mockResolvedValue({ customer_id: 'customer-a', response_version: 'pricing-product-v2' });
  mount('/customer/search?aiConversationId=' + conversationId);
  await waitFor(() => expect(aiV3Api.verifyPricingAcceptance).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled());
  vi.mocked(aiV3Api.verifyPricingAcceptance).mockRejectedValue(new Error('No longer enrolled'));
  fireEvent(window, new Event('focus'));
  expect(await screen.findByRole('link', { name: 'Open test session' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
  cleanup(); mount(); await waitFor(() => expect(aiV3Api.verifyPricingAcceptance).toHaveBeenCalledTimes(3));
  expect(aiV3Api.submit).not.toHaveBeenCalled();
});

function objectivePage() {
  const p = structuredClone(page());
  p.task_state.needs = [{ id: 'basic_service', description: 'repair a kitchen faucet', importance: 'preference' }];
  p.task_state.problem_description = 'repair a kitchen faucet';
  p.messages[0].text = 'repair a kitchen faucet';
  p.task_state.source_refs = [{ field: 'needs', message_id: p.messages[0].id, quote: p.messages[0].text }];
  p.task_state.metadata.field_status.needs = 'inferred';
  return p;
}

it('uses the original Search composer for authorized Pricing and package confirmation', async () => {
  vi.mocked(aiV3Api.pricingCapabilities).mockResolvedValue({ enabled: true, response_version: 'pricing-product-v2', environment: 'synthetic_development_only' });
  const pricing = structuredClone(syntheticExtendedPricingResponse);
  pricing.task_revision = 7;
  pricing.pricing.expires_at = new Date(Date.now() + 300000).toISOString();
  pricing.scope_choice = { status: 'required', question: 'Which defined package?', options: [{ id: 'synthetic.standard-job', label: 'Synthetic standard job' }] };
  vi.mocked(aiV3Api.submit).mockResolvedValue(turn(pricing));
  const saved = page(pricing);
  saved.task_state.category_ids = (pricing.pricing.context as { categories: { id: string }[] }).categories.map(c => c.id);
  vi.mocked(aiV3Api.get).mockResolvedValue(saved);
  mount();
  await screen.findByText(/Synthetic Pricing available in this V3 conversation/);
  expect(aiV3Api.submit).not.toHaveBeenCalled();
  const u = user();
  fireEvent.change(screen.getByLabelText('What can we help with?'), { target: { value: 'How much does a plumber usually charge in Synthetic City?' } });
  await u.click(screen.getByRole('button', { name: 'Search' }));
  await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(1));
  expect(vi.mocked(aiV3Api.submit).mock.calls[0][1]).toMatchObject({ text: 'How much does a plumber usually charge in Synthetic City?', pricing_response_version: 'pricing-product-v2' });
  expect(vi.mocked(aiV3Api.submit).mock.calls[0][1]).not.toHaveProperty('pricing_selection');
  await u.click(await screen.findByRole('button', { name: 'Synthetic standard job' }));
  await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(2));
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1]).toMatchObject({ pricing_response_version: 'pricing-product-v2', pricing_selection: { package_id: 'synthetic.standard-job' } });
  expect(screen.getByTestId('url')).toHaveTextContent('/customer/search?aiConversationId=');
});

it('does not opt an unauthorized Search session into Pricing', async () => {
  mount(); await first();
  await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(1));
  const payload = vi.mocked(aiV3Api.submit).mock.calls[0][1];
  expect(payload).not.toHaveProperty('pricing_response_version');
  expect(payload).not.toHaveProperty('pricing_selection');
});
it('requires explicit bound objective confirmation in the existing single composer before emitting the optional context', async () => {
  vi.mocked(aiV3Api.get).mockResolvedValue(objectivePage());
  const tree = mount(`/customer/search?aiConversationId=${conversationId}`), u = user();
  await screen.findByText('Current objective: repair a kitchen faucet');
  await u.type(screen.getByLabelText('Your service request or reply'), 'repair a kitchen tap');
  await u.click(screen.getByRole('button', { name: 'Review objective replacement' }));
  const dialog = screen.getByRole('dialog', { name: 'Confirm objective replacement' });
  expect(dialog).toHaveTextContent('repair a kitchen faucet'); expect(dialog).toHaveTextContent('repair a kitchen tap');
  expect(aiV3Api.submit).not.toHaveBeenCalled(); expect(tree.container.querySelectorAll('#service-search')).toHaveLength(1);
  await u.click(within(dialog).getByRole('button', { name: 'Confirm replacement and send' }));
  await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(1));
  expect(vi.mocked(aiV3Api.submit).mock.calls[0][1]).toMatchObject({
    expected_revision: 7, text: 'repair a kitchen tap',
    context: { objective_change: { action: 'replace', need_id: 'basic_service', description: 'repair a kitchen tap' } }
  });
  expect(serviceRequestsApi.create).not.toHaveBeenCalled();
});
it('cancelled or edited objective confirmation grants no permission to a normal reply or generic yes', async () => {
  vi.mocked(aiV3Api.get).mockResolvedValue(objectivePage());
  mount(`/customer/search?aiConversationId=${conversationId}`); const u = user();
  await screen.findByText('Current objective: repair a kitchen faucet');
  await u.type(screen.getByLabelText('Your service request or reply'), 'repair a kitchen tap');
  await u.click(screen.getByRole('button', { name: 'Review objective replacement' }));
  await u.click(screen.getByRole('button', { name: 'Keep current objective' }));
  expect(aiV3Api.submit).not.toHaveBeenCalled();
  await u.click(screen.getByRole('button', { name: 'Review objective replacement' }));
  fireEvent.change(screen.getByLabelText('Your service request or reply'), { target: { value: 'Yes' } });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await u.click(screen.getByRole('button', { name: 'Send reply' }));
  await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(1));
  expect(vi.mocked(aiV3Api.submit).mock.calls[0][1]).toMatchObject({ text: 'Yes', context: null });
});
it('retains the exact confirmed operation on explicit transport retry while preserving a newer composer draft', async () => {
  vi.mocked(aiV3Api.get).mockResolvedValue(objectivePage());
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Lost response', null, 'NETWORK_ERROR', undefined));
  mount(`/customer/search?aiConversationId=${conversationId}`); const u = user();
  await screen.findByText('Current objective: repair a kitchen faucet');
  await u.type(screen.getByLabelText('Your service request or reply'), 'repair a kitchen tap');
  await u.click(screen.getByRole('button', { name: 'Review objective replacement' }));
  await u.click(screen.getByRole('button', { name: 'Confirm replacement and send' }));
  const retry = await screen.findByRole('button', { name: 'Retry same request' });
  const receipt = structuredClone(vi.mocked(aiV3Api.submit).mock.calls[0][1]);
  fireEvent.change(screen.getByLabelText('Your service request or reply'), { target: { value: 'A newer draft' } });
  await u.click(retry); await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(2));
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1]).toEqual(receipt);
  await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toHaveValue('A newer draft'));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('409 recovery requires fresh confirmation bound to the recovered revision and a new request ID', async () => {
  const newer = objectivePage(); newer.state_revision = 8; newer.task_state.metadata.revision = 8;
  newer.task_state.needs[0].description = 'repair a garden tap';
  vi.mocked(aiV3Api.get).mockResolvedValueOnce(objectivePage()).mockResolvedValue(newer);
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Conflict', 409, 'STATE_CONFLICT', undefined));
  mount(`/customer/search?aiConversationId=${conversationId}`); const u = user();
  await screen.findByText('Current objective: repair a kitchen faucet');
  await u.type(screen.getByLabelText('Your service request or reply'), 'repair a kitchen tap');
  await u.click(screen.getByRole('button', { name: 'Review objective replacement' }));
  await u.click(screen.getByRole('button', { name: 'Confirm replacement and send' }));
  await screen.findByRole('alert'); await u.click(screen.getByRole('button', { name: 'Reload saved conversation' }));
  await screen.findByText('Current objective: repair a garden tap');
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1); expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await u.click(screen.getByRole('button', { name: 'Review objective replacement' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('repair a garden tap');
  await u.click(screen.getByRole('button', { name: 'Confirm replacement and send' }));
  await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(2));
  const [oldReceipt, freshReceipt] = vi.mocked(aiV3Api.submit).mock.calls.map(call => call[1]);
  expect(freshReceipt.expected_revision).toBe(8); expect(freshReceipt.client_request_id).not.toBe(oldReceipt.client_request_id);
});

it('keeps one Search composer/navigation and completes first message, clarification and grounded follow-up in place', async () => {
  const secondId = '88888888-8888-4888-8888-888888888888';
  const p = page(); const r = grounded([recommendation('Second supplied', 1), recommendation('First supplied', 2)]);
  const p2: ConversationPage = {
    ...p, state_revision: 8, messages: [...p.messages,
    { ...p.messages[0], id: secondId, turn_id: secondId, sequence_no: '3', text: 'Tap' },
    { ...p.messages[1], id: '99999999-9999-4999-8999-999999999999', turn_id: secondId, sequence_no: '4', response: r }], task_state: { ...p.task_state, metadata: { ...p.task_state.metadata, revision: 8 } }
  };
  vi.mocked(aiV3Api.submit).mockResolvedValueOnce(turn()).mockResolvedValueOnce({ ...turn(r), turn_id: secondId });
  vi.mocked(aiV3Api.get).mockResolvedValueOnce(p).mockResolvedValue(p2);
  const tree = mount(); expect(aiV3Api.create).not.toHaveBeenCalled();
  expect(screen.getAllByRole('link', { name: 'Search' })).toHaveLength(1);
  expect(screen.getAllByRole('link', { name: 'AI Assistant' })).toHaveLength(1); // Preserve Main's separate saved-chat entry.
  const original = screen.getByLabelText('What can we help with?');
  const u = await first(); await u.click(await screen.findByRole('button', { name: 'Tap' }));
  const cards = await screen.findAllByRole('article', { name: /supplied: / });
  expect(cards.map(card => card.getAttribute('aria-label'))).toEqual(['Second supplied: Second supplied sink repair', 'First supplied: First supplied sink repair']);
  expect(cards[0]).toHaveTextContent('Option 1'); expect(cards[0]).toHaveTextContent('₺9,007,199,254,740,993.01');
  expect(screen.getByLabelText('Your service request or reply')).toBe(original);
  expect(tree.container.querySelectorAll('#service-search')).toHaveLength(1); expect(tree.container.querySelector('textarea')).toBeNull();
  expect(aiV3Api.create).toHaveBeenCalledTimes(1); expect(aiV3Api.submit).toHaveBeenCalledTimes(2);
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][0]).toBe(conversationId);
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1]).toMatchObject({ text: 'Tap', expected_revision: 7, context: null });
  expect(screen.getByTestId('url')).toHaveTextContent(`/customer/search?aiConversationId=${conversationId}`);
  expect(recommendationApi.recommend).not.toHaveBeenCalled(); expect(recommendationApi.guide).not.toHaveBeenCalled();
  expect(serviceRequestsApi.create).not.toHaveBeenCalled();
});

it('updates the canonical URL before the first submit resolves without remounting or duplicate POST', async () => {
  const pending = deferred<TurnResult>(); vi.mocked(aiV3Api.submit).mockReturnValue(pending.promise);
  mount('/customer/search?q=private+draft&location=private&lat=41&lng=29');
  const input = screen.getByLabelText('What can we help with?'); await user().dblClick(screen.getByRole('button', { name: 'Search' }));
  await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(1));
  expect(screen.getByTestId('url').textContent).toBe(`/customer/search?aiConversationId=${conversationId}`);
  expect(screen.getByLabelText('Your service request or reply')).toBe(input); expect(input).toBeDisabled();
  expect(aiV3Api.get).not.toHaveBeenCalled(); expect(aiV3Api.create).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve(turn())); await screen.findByRole('button', { name: 'Tap' });
});

it('refreshes a known ID with GET only and adopts its server revision', async () => {
  mount(`/customer/search?aiConversationId=${conversationId}`);
  await screen.findByRole('button', { name: 'Tap' });
  expect(aiV3Api.create).not.toHaveBeenCalled(); expect(aiV3Api.submit).not.toHaveBeenCalled();
  await user().click(screen.getByRole('button', { name: 'Tap' }));
  expect(vi.mocked(aiV3Api.submit).mock.calls[0][1].expected_revision).toBe(7);
});

it('keeps an immutable retry receipt after an early-ID handoff and does not replay automatically', async () => {
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Lost reply', null, 'NETWORK_ERROR', undefined));
  vi.mocked(aiV3Api.get).mockResolvedValueOnce({ ...page(), messages: [] });
  mount(); const u = await first(); const retry = await screen.findByRole('button', { name: 'Retry same request' });
  const receipt = structuredClone(vi.mocked(aiV3Api.submit).mock.calls[0][1]);
  fireEvent.change(screen.getByLabelText('Requested date'), { target: { value: '2035-01-10' } });
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1); await u.click(retry);
  await screen.findByRole('button', { name: 'Tap' });
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1]).toEqual(receipt); expect(aiV3Api.create).toHaveBeenCalledTimes(1);
});

it('explains unknown-ID creation loss and retries the identical create request in this tab', async () => {
  vi.mocked(aiV3Api.create).mockRejectedValueOnce(new ApiError('Lost create', null, 'NETWORK_ERROR', undefined));
  mount(); const u = await first(); await screen.findByText(/Refresh cannot recover an unknown ID/);
  const creation = structuredClone(vi.mocked(aiV3Api.create).mock.calls[0][0]);
  expect(aiV3Api.submit).not.toHaveBeenCalled(); expect(screen.getByTestId('url').textContent).toBe('/customer/search');
  await u.click(screen.getByRole('button', { name: 'Retry same request' }));
  await screen.findByRole('button', { name: 'Tap' });
  expect(vi.mocked(aiV3Api.create).mock.calls[1][0]).toEqual(creation);
});

it('blocks sends after a conflict recovery failure until a full fresh GET succeeds', async () => {
  mount(`/customer/search?aiConversationId=${conversationId}`); await screen.findByRole('button', { name: 'Tap' });
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Conflict', 409, 'STATE_CONFLICT', undefined));
  vi.mocked(aiV3Api.get).mockRejectedValueOnce(new TypeError('Offline'));
  await user().click(screen.getByRole('button', { name: 'Tap' }));
  await screen.findByRole('alert');
  await user().click(screen.getByRole('button', { name: 'Reload saved conversation' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reload saved conversation' })).toBeEnabled());
  expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled(); expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
  await user().click(screen.getByRole('button', { name: 'Reload saved conversation' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled());
});

it('discards private history/context and ignores late responses on account switch and logout', async () => {
  const late = deferred<ConversationPage>(); vi.mocked(aiV3Api.get).mockReturnValueOnce(late.promise).mockResolvedValue({ ...page(), messages: [] });
  const tree = mount(`/customer/search?aiConversationId=${conversationId}`);
  vi.mocked(useAuth).mockReturnValue(auth('customer-b')); tree.rerender(<Harness />);
  await waitFor(() => expect(aiV3Api.get).toHaveBeenCalledTimes(2));
  const privatePage = page(); privatePage.messages[0].text = 'Account A private job';
  await act(async () => late.resolve(privatePage)); expect(screen.queryByText('Account A private job')).not.toBeInTheDocument();
  vi.mocked(useAuth).mockReturnValue(auth(null)); tree.rerender(<Harness />);
  expect(screen.queryByText('Account A private job')).not.toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
});

it('omits URL location as authority and includes only a newly selected location, without placeId or radius', async () => {
  mount('/customer/search?location=URL+location&lat=41&lng=29&radiusKm=50'); const u = await first();
  await screen.findByRole('button', { name: 'Tap' }); expect(vi.mocked(aiV3Api.submit).mock.calls[0][1].context).toBeNull();
  const loc = screen.getByRole('combobox', { name: 'Search location' }); await u.clear(loc); await u.type(loc, 'Kad');
  await within(loc.closest('.location-autocomplete') as HTMLElement).findByRole('option', { name: /Kadikoy/ }); await u.keyboard('{ArrowDown}{Enter}');
  await u.click(screen.getByRole('button', { name: 'Tap' }));
  await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(2));
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1].context).toEqual({ location: { latitude: 41, longitude: 29, label: 'Kadikoy, Istanbul', precision: 'area_centre' } });
  await screen.findByRole('button', { name: 'Tap' }); await u.click(screen.getByRole('button', { name: 'Tap' }));
  expect(vi.mocked(aiV3Api.submit).mock.calls[2][1].context).toBeNull();
});

it('validates a complete optional schedule and does not resend unchanged fields', async () => {
  mount(); const u = user(); await u.type(screen.getByLabelText('What can we help with?'), 'Plumbing');
  fireEvent.change(screen.getByLabelText('Requested date'), { target: { value: '2035-01-10' } });
  await u.click(screen.getByRole('button', { name: 'Search' })); expect(await screen.findByRole('alert')).toHaveTextContent('Complete the requested'); expect(aiV3Api.create).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Requested start time'), { target: { value: '10:00' } });
  fireEvent.change(screen.getByLabelText('Requested end time'), { target: { value: '11:00' } });
  fireEvent.change(screen.getByLabelText('Service timezone'), { target: { value: 'Europe/Istanbul' } });
  await u.click(screen.getByRole('button', { name: 'Search' })); await screen.findByRole('button', { name: 'Tap' });
  expect(vi.mocked(aiV3Api.submit).mock.calls[0][1].context).toEqual({ starts_at: '2035-01-10T10:00:00+03:00', ends_at: '2035-01-10T11:00:00+03:00', timezone: 'Europe/Istanbul' });
  await u.click(screen.getByRole('button', { name: 'Tap' })); expect(vi.mocked(aiV3Api.submit).mock.calls[1][1].context).toBeNull();
});

it.each(['AI_V3_DISABLED', 'AI_V3_NOT_READY', 'AI_V3_UNAVAILABLE', 'AI_V3_TIMEOUT'])('keeps manual browse explicit for %s without legacy fallback', async code => {
  vi.mocked(aiV3Api.create).mockRejectedValue(new ApiError('Unavailable', code === 'AI_V3_TIMEOUT' ? 504 : 503, code, undefined));
  mount(); const u = await first(); await screen.findByRole('alert');
  expect(recommendationApi.recommend).not.toHaveBeenCalled(); expect(recommendationApi.preview).not.toHaveBeenCalled(); expect(recommendationApi.guide).not.toHaveBeenCalled();
  await u.click(screen.getByRole('button', { name: 'Browse services manually' }));
  expect(await screen.findByText('Existing manual results')).toBeInTheDocument(); expect(screen.getByTestId('url')).toHaveTextContent('q=The+sink+leaks');
});

it('retains prompts, categories, View all and query/location/radius manual navigation without V3 creation', async () => {
  const u = user(); mount(); await u.click(screen.getByRole('button', { name: /Home cleaning this weekend/ }));
  expect(screen.getByLabelText('What can we help with?')).toHaveValue('Home cleaning this weekend'); expect(aiV3Api.create).not.toHaveBeenCalled();
  await u.click(screen.getByRole('button', { name: /Cleaning.*Homes, offices/ }));
  expect(screen.getByTestId('url')).toHaveTextContent('categoryId=category-cleaning'); cleanup();
  mount(); await u.click(screen.getByRole('link', { name: /View all services/ })); expect(screen.getByTestId('url')).toHaveTextContent('/customer/search/results?page=1'); cleanup();
  mount('/customer/search?q=plumber&location=Istanbul&lat=41&lng=29&radiusKm=20');
  await u.click(screen.getByRole('button', { name: 'Browse services manually' }));
  expect(screen.getByTestId('url')).toHaveTextContent('q=plumber&location=Istanbul&lat=41&lng=29&radiusKm=20'); expect(aiV3Api.create).not.toHaveBeenCalled();
});

it('keeps keyboard focus/validation and refuses malformed IDs without a request', async () => {
  mount(); const u = user(); const input = screen.getByLabelText('What can we help with?'); input.focus(); await u.keyboard('{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a service'); expect(input).toHaveAccessibleDescription('Enter a service or describe what you need.');
  expect(input).toHaveFocus(); cleanup(); mount('/customer/search?aiConversationId=bad-id');
  expect(screen.getByRole('alert')).toHaveTextContent('invalid'); expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
  expect(aiV3Api.get).not.toHaveBeenCalled(); expect(aiV3Api.create).not.toHaveBeenCalled();
});

it('preserves explicit detail/quote review and Main attachment retry without duplicate request creation', async () => {
  vi.mocked(aiV3Api.get).mockResolvedValue(page(grounded()));
  vi.mocked(serviceRequestsApi.create).mockResolvedValue({ serviceRequest: { id: 'saved-request' } } as Awaited<ReturnType<typeof serviceRequestsApi.create>>);
  vi.mocked(serviceRequestsApi.uploadAttachment).mockResolvedValueOnce({} as never).mockRejectedValueOnce(new Error('Upload offline')).mockResolvedValueOnce({} as never);
  mount(`/customer/search?aiConversationId=${conversationId}`); const u = user();
  const trigger = await screen.findByRole('button', { name: 'View details' }); await u.click(trigger);
  expect(screen.getByRole('dialog')).toHaveTextContent('reference price'); expect(screen.getByRole('dialog')).toHaveTextContent('Ask the provider for service details and a quote.');
  expect(serviceRequestsApi.create).not.toHaveBeenCalled(); await u.keyboard('{Escape}'); await waitFor(() => expect(trigger).toHaveFocus()); await u.click(trigger);
  await u.click(screen.getByRole('button', { name: 'Request a Quote' }));
  fireEvent.change(screen.getByLabelText('Preferred date'), { target: { value: '2035-01-10' } });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('radio', { name: /09:00/ }));
  const dialog = screen.getByRole('dialog');
  const locationInput = within(dialog).getByRole('combobox', {
    name: /Service location/,
  });

  await u.type(locationInput, 'Kadikoy');

  await u.click(
    await within(dialog).findByRole('button', {
      name: 'Kadikoy Istanbul',
    }),
  );

  await waitFor(() => {
    expect(locationsApi.resolve).toHaveBeenCalledWith(
      'token-kadikoy',
      expect.any(AbortSignal),
    );
  });

  await u.upload(screen.getByLabelText('Choose site photos or video'), [new File(['a'], 'one.png', { type: 'image/png' }), new File(['b'], 'two.png', { type: 'image/png' })]);
  await u.click(screen.getByRole('button', { name: 'Continue to Review' })); expect(serviceRequestsApi.create).not.toHaveBeenCalled();
  await u.click(screen.getByRole('button', { name: 'Submit Request' }));
  await screen.findByRole('alert'); expect(serviceRequestsApi.create).toHaveBeenCalledTimes(1); expect(serviceRequestsApi.uploadAttachment).toHaveBeenCalledTimes(2);
  await u.click(screen.getByRole('button', { name: 'Retry submission' })); await screen.findByText('Saved marketplace request');
  expect(serviceRequestsApi.create).toHaveBeenCalledTimes(1); expect(serviceRequestsApi.uploadAttachment).toHaveBeenCalledTimes(3);
  expect(vi.mocked(serviceRequestsApi.create).mock.calls[0][0]).toMatchObject({ serviceId: recommendation().service_id, providerId: recommendation().provider_id, locationId: 'place-db' });
});

it('keeps old cards inactive after a completed superseding clarification at the same revision', async () => {
  const old = page(grounded()), nextId = '88888888-8888-4888-8888-888888888888';
  vi.mocked(aiV3Api.get).mockResolvedValueOnce(old);
  mount(`/customer/search?aiConversationId=${conversationId}`); const u = user();
  const details = await screen.findByRole('button', { name: 'View details' });
  await u.click(details); expect(screen.getByRole('dialog')).toBeInTheDocument(); await u.keyboard('{Escape}');
  const clarification = { status: 'clarification' as const, clarification: { question: 'What specific requirements do you have?', missing_fields: ['needs' as const], options: [] }, message: 'Please answer the task question to continue.', next_action: 'answer_clarification' as const, task_revision: 7, metadata: { prompt_version: null, schema_version: 'ai-v3-phase3-decision-v1' as const } };
  const newer = {
    ...old, messages: [...old.messages,
    { ...old.messages[0], id: nextId, turn_id: nextId, sequence_no: '3', text: 'The faucet only leaks when I turn it off.' },
    { ...old.messages[1], id: '99999999-9999-4999-8999-999999999999', turn_id: nextId, sequence_no: '4', response: clarification }],
  };
  vi.mocked(aiV3Api.get).mockResolvedValue(newer);
  vi.mocked(aiV3Api.submit).mockResolvedValue({ ...turn(clarification), turn_id: nextId });
  fireEvent.change(screen.getByLabelText('Your service request or reply'), { target: { value: 'The faucet only leaks when I turn it off.' } });
  await u.click(screen.getByRole('button', { name: 'Send reply' }));
  await screen.findByText('Details to confirm: Requirements');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled());
  expect(details).toBeDisabled(); expect(screen.getByText('Earlier response')).toBeInTheDocument();
  fireEvent.click(details); expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(serviceRequestsApi.create).not.toHaveBeenCalled(); expect(serviceRequestsApi.uploadAttachment).not.toHaveBeenCalled();
});

// Admission regressions: the visible form, sent receipt and admitted edits have
// independent lifetimes. Never infer admission from these synthetic text values.
async function selectDestination(u: ReturnType<typeof user>, newer = false) {
  if (newer) vi.mocked(locationSuggestionsApi.list).mockResolvedValue({ suggestions: [{ placeId: 'other-place', label: 'Besiktas, Istanbul', mainText: 'Besiktas', secondaryText: 'Istanbul', latitude: 41.04, longitude: 29.01, resultType: 'suburb', selectionToken: 'token-besiktas' }] });
  const input = screen.getByRole('combobox', { name: 'Search location' });
  await u.clear(input); await u.type(input, newer ? 'Besi' : 'Kad');
  const option = await within(input.closest('.location-autocomplete') as HTMLElement).findByRole('option', { name: newer ? /Besiktas/ : /Kadikoy/ });
  await u.click(within(option).getByRole('button'));
  expect(input).toHaveValue(newer ? 'Besiktas, Istanbul' : 'Kadikoy, Istanbul');
}
function editInterval(date = '2035-01-10') {
  fireEvent.change(screen.getByLabelText('Requested date'), { target: { value: date } });
  fireEvent.change(screen.getByLabelText('Requested start time'), { target: { value: '10:00' } });
  fireEvent.change(screen.getByLabelText('Requested end time'), { target: { value: '11:00' } });
  fireEvent.change(screen.getByLabelText('Service timezone'), { target: { value: 'Europe/Istanbul' } });
}
function savedRevision(revision: number, response = grounded()): ConversationPage {
  const saved = page({ ...response, task_revision: revision });
  return { ...saved, state_revision: revision, task_state: { ...saved.task_state, metadata: { ...saved.task_state.metadata, revision } } };
}
function sendVisible(text = 'Use the selected service destination and interval') {
  fireEvent.change(screen.getByLabelText('Your service request or reply'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
}
const originalLocation = { latitude: 41, longitude: 29, label: 'Kadikoy, Istanbul', precision: 'area_centre' };
const originalInterval = { starts_at: '2035-01-10T10:00:00+03:00', ends_at: '2035-01-10T11:00:00+03:00', timezone: 'Europe/Istanbul' };

it.each(['location', 'schedule', 'both'])('retains rejected %s edits through STATE_CONFLICT recovery and explicit resubmission', async fields => {
  mount(`/customer/search?aiConversationId=${conversationId}`); await screen.findByRole('button', { name: 'Tap' }); const u = user();
  if (fields !== 'schedule') await selectDestination(u);
  if (fields !== 'location') editInterval();
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Conflict', 409, 'STATE_CONFLICT', undefined));
  vi.mocked(aiV3Api.get).mockResolvedValue(savedRevision(8));
  sendVisible(); await screen.findByRole('alert');
  await u.click(screen.getByRole('button', { name: 'Reload saved conversation' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled());
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
  const firstReceipt = structuredClone(vi.mocked(aiV3Api.submit).mock.calls[0][1]);
  const expected = { ...(fields !== 'schedule' ? { location: originalLocation } : {}), ...(fields !== 'location' ? originalInterval : {}) };
  expect(firstReceipt.context).toEqual(expected);
  fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(2));
  const secondReceipt = vi.mocked(aiV3Api.submit).mock.calls[1][1];
  expect(secondReceipt.context).toEqual(expected); expect(secondReceipt.expected_revision).toBe(8);
  expect(secondReceipt.client_request_id).not.toBe(firstReceipt.client_request_id);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled());
  sendVisible('Explain these options'); await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(3));
  expect(vi.mocked(aiV3Api.submit).mock.calls[2][1].context).toBeNull();
});

it.each([[400, 'INVALID_AI_INPUT'], [429, 'AI_RATE_LIMITED'], [429, 'RATE_LIMITED']] as const)('retains context after definitive non-admission %s %s', async (status, code) => {
  mount(`/customer/search?aiConversationId=${conversationId}`); await screen.findByRole('button', { name: 'Tap' }); const u = user();
  await selectDestination(u); editInterval();
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Rejected before admission', status, code, undefined, 1000));
  sendVisible(); await screen.findByRole('alert');
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
  if (status === 429) expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled(), { timeout: 2500 });
  fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(2));
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1].context).toEqual({ location: originalLocation, ...originalInterval });
});

it.each(['admitted', 'rejected'])('preserves newer form edits when an older pending request is %s', async outcome => {
  mount(`/customer/search?aiConversationId=${conversationId}`); await screen.findByRole('button', { name: 'Tap' }); const u = user();
  await selectDestination(u); editInterval();
  let resolve!: (value: TurnResult) => void; let reject!: (error: Error) => void;
  vi.mocked(aiV3Api.submit).mockReturnValueOnce(new Promise((yes, no) => { resolve = yes; reject = no; }));
  sendVisible(); await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(1));
  await selectDestination(u, true); editInterval('2035-01-11');
  await act(async () => { if (outcome === 'admitted') resolve(turn()); else reject(new ApiError('Conflict', 409, 'STATE_CONFLICT', undefined)); });
  if (outcome === 'rejected') await u.click(screen.getByRole('button', { name: 'Reload saved conversation' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled());
  expect(screen.getByRole('combobox', { name: 'Search location' })).toHaveValue('Besiktas, Istanbul');
  expect(screen.getByLabelText('Requested date')).toHaveValue('2035-01-11');
  sendVisible('Use the newer selection'); await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(2));
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1].context).toEqual({ location: { latitude: 41.04, longitude: 29.01, label: 'Besiktas, Istanbul', precision: 'area_centre' }, ...originalInterval, starts_at: '2035-01-11T10:00:00+03:00', ends_at: '2035-01-11T11:00:00+03:00' });
});

it('keeps a byte-equivalent uncertain retry and sends newer context only on the next explicit turn', async () => {
  mount(`/customer/search?aiConversationId=${conversationId}`); await screen.findByRole('button', { name: 'Tap' }); const u = user();
  await selectDestination(u); editInterval();
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Lost response', null, 'NETWORK_ERROR', undefined));
  sendVisible(); await screen.findByRole('button', { name: 'Retry same request' });
  const receipt = JSON.stringify(vi.mocked(aiV3Api.submit).mock.calls[0][1]);
  await selectDestination(u, true); editInterval('2035-01-11');
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
  await u.click(screen.getByRole('button', { name: 'Retry same request' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled());
  expect(JSON.stringify(vi.mocked(aiV3Api.submit).mock.calls[1][1])).toBe(receipt);
  sendVisible('Use the newer selection'); await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(3));
  expect(vi.mocked(aiV3Api.submit).mock.calls[2][1].context).toMatchObject({ location: { label: 'Besiktas, Istanbul', latitude: 41.04 }, starts_at: '2035-01-11T10:00:00+03:00' });
});

it.each(['STATE_CONFLICT', 'IDEMPOTENCY_CONFLICT', 'TURN_IN_PROGRESS'])('fails closed for %s until full recovery and keeps superseded cards inactive', async code => {
  vi.mocked(aiV3Api.get).mockResolvedValue(page(grounded()));
  mount(`/customer/search?aiConversationId=${conversationId}`);
  const staleDetails = await screen.findByRole('button', { name: 'View details' });
  await user().click(staleDetails); expect(screen.getByRole('dialog')).toBeInTheDocument();
  vi.mocked(aiV3Api.submit).mockRejectedValueOnce(new ApiError('Conflict', 409, code, undefined));
  vi.mocked(aiV3Api.get).mockRejectedValueOnce(new TypeError('Recovery offline'));
  // Also exercise the parent guard against a stale background event/modal handoff.
  sendVisible(); await screen.findByRole('alert');
  await user().click(screen.getByRole('button', { name: 'Reload saved conversation' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reload saved conversation' })).toBeEnabled());
  expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
  expect(screen.getByLabelText('Your service request or reply')).toBeDisabled(); expect(staleDetails).toBeDisabled();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(staleDetails); expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(serviceRequestsApi.create).not.toHaveBeenCalled(); expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Browse services manually' })).toBeEnabled();
  const recovered = savedRevision(9); recovered.messages.push({ ...recovered.messages[0], id: '88888888-8888-4888-8888-888888888888', turn_id: '88888888-8888-4888-8888-888888888888', sequence_no: '3', text: 'A superseding turn', status: 'failed' });
  vi.mocked(aiV3Api.get).mockResolvedValue(recovered);
  await user().click(screen.getByRole('button', { name: 'Reload saved conversation' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled());
  expect(screen.getByRole('button', { name: 'View details' })).toBeDisabled(); expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  sendVisible('Explicit fresh turn'); await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(2));
  expect(vi.mocked(aiV3Api.submit).mock.calls[1][1].expected_revision).toBe(9);
});

it('discards an open quote modal across a history reload instead of reopening a stale handoff', async () => {
  vi.mocked(aiV3Api.get).mockResolvedValue(page(grounded())); mount(`/customer/search?aiConversationId=${conversationId}`); const u = user();
  await u.click(await screen.findByRole('button', { name: 'View details' })); await u.click(screen.getByRole('button', { name: 'Request a Quote' }));
  const next = deferred<ConversationPage>(); vi.mocked(aiV3Api.get).mockReturnValueOnce(next.promise);
  fireEvent.click(screen.getByRole('button', { name: 'Reload saved conversation' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await act(async () => next.resolve(savedRevision(8)));
  await waitFor(() => expect(screen.getByRole('button', { name: 'View details' })).toBeEnabled());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(serviceRequestsApi.create).not.toHaveBeenCalled();
  await u.click(screen.getByRole('button', { name: 'View details' })); expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('explains empty history after refresh before admission and rechecks without replaying the first POST', async () => {
  const firstPost = deferred<TurnResult>(); vi.mocked(aiV3Api.submit).mockReturnValueOnce(firstPost.promise);
  const tree = mount(); await first(); await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(1));
  expect(screen.getByTestId('url')).toHaveTextContent(conversationId); tree.unmount();
  vi.mocked(aiV3Api.get).mockResolvedValueOnce({ ...conversation, messages: [], next_cursor: null });
  mount(`/customer/search?aiConversationId=${conversationId}`);
  await screen.findByText(/If you refreshed while a first message was in flight/);
  expect(screen.queryByText(/first message (failed|succeeded)/i)).not.toBeInTheDocument();
  expect(aiV3Api.submit).toHaveBeenCalledTimes(1); expect(aiV3Api.create).toHaveBeenCalledTimes(1);
  await act(async () => firstPost.resolve(turn()));
  await user().click(screen.getByRole('button', { name: 'Reload saved conversation' }));
  await screen.findByText('The sink leaks'); expect(aiV3Api.submit).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/If you refreshed while a first message was in flight/)).not.toBeInTheDocument();
});

function CurrentPath() { return <p data-testid="path">{useLocation().pathname}</p>; }

it('shows quick prompts in Turkish but fills the box with the English query the parser understands', async () => {
  await i18n.changeLanguage('tr');
  render(<MemoryRouter initialEntries={['/customer/search']}><SearchPage /><CurrentPath /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: /Yarın sabah uygun fiyatlı tesisatçı/ }));
  expect(screen.getByLabelText('Size nasıl yardımcı olabiliriz?')).toHaveValue('Affordable plumber tomorrow morning');
  expect(screen.getByTestId('path')).toHaveTextContent('/customer/search');
});

it('keeps a typed query when the language changes', async () => {
  render(<MemoryRouter><SearchPage /></MemoryRouter>);
  const input = screen.getByLabelText('What can we help with?');
  fireEvent.change(input, { target: { value: 'tesisatçı lazım' } });
  await act(() => i18n.changeLanguage('tr'));
  expect(input).toHaveValue('tesisatçı lazım');
  expect(screen.getByRole('button', { name: /Çamaşır makinesi tamiri/ })).toBeInTheDocument();
});

it('keeps the original search design without customer onboarding prompts', () => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer-original', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  render(<MemoryRouter><SearchPage /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'Find the right service for the job.' })).toBeInTheDocument();
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  expect(screen.queryByText('NEW HERE?')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Dismiss|Find services/ })).not.toBeInTheDocument();
  expect(screen.getByLabelText('What can we help with?')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
  expect(categoriesApi.list).toHaveBeenCalledTimes(1);
});
