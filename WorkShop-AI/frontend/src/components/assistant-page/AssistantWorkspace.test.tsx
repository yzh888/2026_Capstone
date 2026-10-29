import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistantPage } from '../../pages/AssistantPage';
import { clearApiCache, configureTokenStore } from '../../api/client';
import { conversation, conversationId, grounded, page, recommendation, turn, turnId } from '../../test/aiV3Fixtures';
import type { AiContext, ConversationPage, PublicResponse } from '../../types/aiV3';
import type { LocationSuggestion, SearchLocation } from '../../types/api';
import { serviceRequestsApi } from '../../api/serviceRequests';
import i18n from '../../i18n';

vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'customer', roles: ['customer'] } }) }));
vi.mock('../../api/serviceRequests', () => ({ serviceRequestsApi: { create: vi.fn(), uploadAttachment: vi.fn() } }));
vi.mock('../search/LocationAutocomplete', () => ({
  LocationAutocomplete: ({ onChange, onSelectSuggestion }: {
    onChange(location: SearchLocation): void;
    onSelectSuggestion?: (suggestion: LocationSuggestion) => void;
  }) => <button type="button" onClick={() => {
    const location = { latitude: 40.99, longitude: 29.029, label: 'Kadıköy, Istanbul' };
    onChange(location);
    onSelectSuggestion?.({ ...location, placeId: 'place-1', mainText: 'Kadıköy', secondaryText: 'Istanbul', resultType: 'district', selectionToken: 'selection-1' });
  }}>Choose test location</button>
}));

const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown, status = 200) => new Response(JSON.stringify({ data }), { status });
let saved: ConversationPage;
let submit: () => Response | Promise<Response>;
let pricing = false;
const posts = () => fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith('/messages') && init?.method === 'POST');
const payload = (index = posts().length - 1) => JSON.parse(posts()[index][1]!.body as string);

beforeEach(async () => {
  clearApiCache(); localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks(); pricing = false;
  await i18n.changeLanguage('en');
  configureTokenStore({ getAccessToken: () => 'synthetic', getRefreshToken: () => null, setSession: vi.fn(), clear: vi.fn() });
  saved = page(); saved.task_state.needs = [{ id: 'basic_service', description: 'Repair a sink', importance: 'preference' }];
  submit = () => json(turn());
  fetchMock.mockImplementation(async (url, init) => {
    const path = String(url);
    if (path.includes('/pricing-capabilities')) return new Response(JSON.stringify({ enabled: pricing, response_version: 'pricing-product-v2', environment: 'synthetic_development_only' }));
    if (path.includes('/services/')) {
      const serviceId = path.split('/').at(-1)!;
      const rank = Number(serviceId.slice(-12));
      const card = recommendation(rank === 2 ? 'Second provider' : 'Ada Plumbing', rank);
      return new Response(JSON.stringify({ service: { id: serviceId, providerId: card.provider_id, categoryId: card.service.category.id,
        title: 'Current sink repair listing', description: 'Current public listing', priceMinor: 15000, currency: 'AUD', skills: [], status: 'active', createdAt: '', updatedAt: '' } }));
    }
    if (path.includes('/providers/')) {
      const providerId = path.split('/').at(-1)!;
      return new Response(JSON.stringify({ provider: { id: providerId, businessName: 'Current plumbing provider', ratingAverage: 4.5, ratingCount: 2, verificationStatus: 'verified' } }));
    }
    if (path.includes('/categories/')) return new Response(JSON.stringify({ category: { id: recommendation().service.category.id, name: 'Plumbing', slug: 'plumbing', isActive: true } }));
    if (path.endsWith('/locations/resolve') && init?.method === 'POST') return new Response(JSON.stringify({ location: { id: 'location-1', city: 'Istanbul', district: 'Kadıköy', latitude: 40.99, longitude: 29.029 }, created: false }));
    if (path.includes('/locations')) return new Response(JSON.stringify({ locations: [{ id: 'location-1', city: 'Istanbul', district: 'Kadıköy', latitude: 40.99, longitude: 29.029 }], pagination: { page: 1, limit: 100, total: 1, totalPages: 1 } }));
    if (path.endsWith('/messages') && init?.method === 'POST') return submit();
    if (init?.method === 'POST') return json(conversation, 201);
    if (init?.method === 'DELETE') return new Response(null, { status: 204 });
    return json(saved);
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function RouteProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <output data-testid="route-snapshot" hidden>{JSON.stringify({ pathname: location.pathname, state: location.state })}</output>
    <button type="button" onClick={() => navigate('/history-away')}>Leave Assistant for history test</button>
    <button type="button" onClick={() => navigate(-1)}>Restore previous history entry</button>
    <button type="button" onClick={() => navigate(`/customer/assistant/${conversationId}`, {
      state: { pricingSelection: { quote_id: turnId }, pricingContext: { category_id: recommendation().service.category.id } },
    })}>Open a fresh Pricing handoff</button>
  </>;
}
const routeSnapshot = () => JSON.parse(screen.getByTestId('route-snapshot').textContent!);

function mockDocumentNavigation(type: string) {
  vi.stubGlobal('performance', new Proxy(performance, {
    get(target, key) {
      if (key === 'getEntriesByType') return () => [{ entryType: 'navigation', type }];
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }));
}

async function mount(route = `/customer/assistant/${conversationId}`, state?: object) {
  const view = render(<MemoryRouter initialEntries={[{ pathname: route, state }]}><RouteProbe /><Routes>
    <Route path="/customer/assistant/:conversationId?" element={<AssistantPage />} />
    <Route path="/customer/requests/:id" element={<p>Quote request submitted</p>} />
    <Route path="/history-away" element={<p>Other page for history test</p>} />
  </Routes></MemoryRouter>);
  await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toBeEnabled());
  return view;
}
function draft(text = 'I need someone who can repair a kitchen tap.') {
  fireEvent.change(screen.getByLabelText('Your service request or reply'), { target: { value: text } });
}
// The submit action reads "Find services" for a new request and "Send" for a follow-up.
const SEND = /^(Send|Find services)$/;
async function send(text = 'No special requirements.') {
  const count = posts().length;
  draft(text); fireEvent.click(screen.getByRole('button', { name: SEND }));
  await waitFor(() => expect(posts()).toHaveLength(count + 1));
  await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toBeEnabled());
}
// Location and schedule editors open on demand from the condition chips.
function editContext() {
  if (!screen.queryByRole('button', { name: 'Choose test location' })) fireEvent.click(screen.getByRole('button', { name: /^(Add location|Change location)$/ }));
  if (!screen.queryByLabelText('Requested date (optional)')) fireEvent.click(screen.getByRole('button', { name: /^(Add a preferred time|Change time)$/ }));
}
const pendingLocation = () => screen.queryByRole('button', { name: "Don't send this location" });
const pendingSchedule = () => screen.queryByRole('button', { name: "Don't send this time" });
const openObjective = () => fireEvent.click(screen.getByRole('button', { name: 'Change request' }));
const objectiveRegion = () => screen.queryByRole('region', { name: 'Confirm objective replacement' });
const confirmObjective = () => fireEvent.click(within(objectiveRegion()!).getByRole('button', { name: 'Change request' }));
function fillSchedule() {
  for (const [label, value] of [['Requested date (optional)', '2026-10-10'], ['Requested start time', '10:00'], ['Requested end time', '12:00'], ['Service timezone', 'Europe/Istanbul']]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
}

describe('independent Assistant using the real adapter and mocked HTTP', () => {
  it('requires explicit objective replacement and never adds the operation to later replies', async () => {
    await mount(); draft();
    openObjective();
    expect(posts()).toHaveLength(0);
    expect(objectiveRegion()).toHaveTextContent('Repair a sink');
    expect(screen.getByRole('button', { name: SEND })).toBeDisabled();
    confirmObjective();
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(payload().context.objective_change).toEqual({ action: 'replace', need_id: 'basic_service', description: payload().text });
    expect(payload().expected_revision).toBe(7);
    await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toBeEnabled());
    await send('Please keep the other details.');
    expect(posts()).toHaveLength(2); expect(payload().context).toBeNull();
  });

  it('shows the current draft as the replacement and never submits until the user confirms', async () => {
    await mount(); draft(); openObjective();
    draft('Repair the kitchen tap instead.');
    expect(objectiveRegion()).toHaveTextContent('Change to: Repair the kitchen tap instead.');
    expect(posts()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Keep current request' }));
    expect(objectiveRegion()).toBeNull();
    expect(posts()).toHaveLength(0);
  });

  it('cancels replacement without submitting and sends normal replies without objective_change', async () => {
    await mount(); draft(); openObjective();
    fireEvent.click(screen.getByRole('button', { name: 'Keep current request' }));
    expect(posts()).toHaveLength(0);
    await send(); expect(payload().context).toBeNull();
  });

  it('does not submit edits, consumes location and schedule on admission, and allows explicit re-inclusion', async () => {
    await mount(); editContext(); fireEvent.click(screen.getByRole('button', { name: 'Choose test location' })); fillSchedule();
    expect(posts()).toHaveLength(0);
    await send();
    expect(payload().context).toMatchObject({ location: { latitude: 40.99, longitude: 29.029, precision: 'area_centre' }, starts_at: '2026-10-10T10:00:00+03:00', ends_at: '2026-10-10T12:00:00+03:00', timezone: 'Europe/Istanbul' });
    expect(pendingLocation()).toBeNull();
    expect(pendingSchedule()).toBeNull();
    await send('Continue please.'); expect(payload().context).toBeNull();
    // Picking a place closes the service-area popover; reopen it to re-include the same place.
    editContext(); fireEvent.click(screen.getByRole('button', { name: 'Send with my next message' }));
    await send('Confirm this service location'); expect(payload().context.location).toBeDefined();
    expect(payload().context).not.toHaveProperty('starts_at');
    fireEvent.click(screen.getByRole('button', { name: 'Send this time with my next message' }));
    await send('Use this schedule again.'); expect(payload().context.starts_at).toBeDefined();
    expect(payload().context).not.toHaveProperty('location');
  });

  it('keeps selections across first-conversation creation instead of re-including them after routing', async () => {
    await mount('/customer/assistant'); editContext(); fireEvent.click(screen.getByRole('button', { name: 'Choose test location' })); fillSchedule();
    await send(); expect(posts()).toHaveLength(1);
    expect(screen.getByLabelText('Requested end time')).toHaveValue('12:00');
    expect(pendingLocation()).toBeNull();
    await send('Continue please.'); expect(payload().context).toBeNull();
  });

  it('retries the exact immutable context receipt after a lost response', async () => {
    let attempt = 0; submit = () => { if (++attempt === 1) throw new TypeError('Synthetic lost response'); return json(turn()); };
    await mount('/customer/assistant'); editContext(); fireEvent.click(screen.getByRole('button', { name: 'Choose test location' })); fillSchedule();
    draft(); fireEvent.click(screen.getByRole('button', { name: SEND }));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(posts()).toHaveLength(2)); expect(payload(1)).toEqual(payload(0));
    await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toBeEnabled());
    await send('Continue please.'); expect(payload().context).toBeNull();
  });

  it('requires saved-state recovery and fresh objective confirmation after a non-admitted 409', async () => {
    submit = () => new Response(JSON.stringify({ error: { code: 'STATE_CONFLICT', message: 'Changed' } }), { status: 409 });
    await mount(); draft(); openObjective();
    confirmObjective();
    await screen.findByRole('alert'); expect(screen.getByLabelText('Your service request or reply')).toBeDisabled();
    expect(objectiveRegion()).toBeNull();
    saved = { ...saved, state_revision: 8, task_state: { ...saved.task_state, metadata: { ...saved.task_state.metadata, revision: 8 } } };
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toBeEnabled());
    submit = () => json(turn());
    openObjective();
    confirmObjective();
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(payload().expected_revision).toBe(8); expect(payload().client_request_id).not.toBe(payload(0).client_request_id);
  });

  it('retains explicit objective replacement permission only for the immutable transport retry', async () => {
    let attempt = 0;
    submit = () => { if (++attempt === 1) throw new TypeError('Synthetic lost response'); return json(turn()); };
    await mount(); draft();
    openObjective();
    confirmObjective();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(payload(1)).toEqual(payload(0));
    expect(payload().context.objective_change.description).toBe(payload().text);
    await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toBeEnabled());
    await send(); expect(payload().context).toBeNull();
  });

  it('blocks incomplete saved-interval corrections before HTTP and allows text-only follow-ups', async () => {
    saved.task_state.starts_at = '2026-10-10T10:00:00+03:00'; saved.task_state.ends_at = '2026-10-10T12:00:00+03:00'; saved.task_state.timezone = 'Europe/Istanbul';
    await mount(); editContext(); fireEvent.change(screen.getByLabelText('Service timezone'), { target: { value: 'Europe/Istanbul' } });
    draft(); fireEvent.click(screen.getByRole('button', { name: SEND }));
    expect(screen.getByRole('alert')).toBeInTheDocument(); expect(posts()).toHaveLength(0);
    fireEvent.click(pendingSchedule()!);
    await send(); expect(payload().context).toBeNull();
  });

  it('distinguishes admitted failed drafts and does not silently resubmit them', async () => {
    submit = () => { saved = page(undefined, 'failed'); return json({ ...turn(), status: 'failed', response: null, error_code: 'AI_V3_TIMEOUT' }); };
    await mount(); editContext(); fireEvent.click(screen.getByRole('button', { name: 'Choose test location' }));
    await send(); expect(screen.getByText(/Your last message with these details didn't go through/)).toBeInTheDocument();
    expect(pendingLocation()).toBeNull();
    await send(); expect(payload().context).toBeNull();
  });

  it('confirms a selected location with the fixed phrase without losing the typed draft or showing it as saved', async () => {
    const question: PublicResponse = { status: 'clarification', clarification: { question: 'Which city or district is this service needed in?', missing_fields: ['location_ref'], options: [] },
      message: 'Please answer the task question to continue.', next_action: 'answer_clarification', task_revision: 7, metadata: { schema_version: 'ai-v3-phase3-decision-v1', prompt_version: null } };
    saved = page(question);
    saved.task_state = { ...saved.task_state, location_ref: null, metadata: { ...saved.task_state.metadata, location: null,
      location_authority: { status: 'pending', revision: 1 }, field_status: { ...saved.task_state.metadata.field_status, location_ref: 'unknown' } } };
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Choose test location' }));
    draft('Please also check the shower.');
    fireEvent.click(screen.getByRole('button', { name: 'Use Kadıköy, Istanbul' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    // The backend only accepts this fixed phrase together with the selection sent in the same turn.
    expect(payload().text).toBe('Use this service location');
    expect(payload().context.location).toMatchObject({ latitude: 40.99, longitude: 29.029, precision: 'area_centre' });
    await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toHaveValue('Please also check the shower.'));
    // Sent but not confirmed by the server: never shown as a saved location.
    expect(await screen.findByText('Kadıköy, Istanbul · not confirmed yet')).toBeInTheDocument();
    expect(screen.queryByText('Not set yet')).toBeNull();
    expect(screen.getByText(/We couldn't confirm the area from your message/)).toBeInTheDocument();
  });

  it('clears context and confirmation on new-conversation and recent-conversation navigation', async () => {
    await mount(); editContext(); fireEvent.click(screen.getByRole('button', { name: 'Choose test location' })); fillSchedule();
    draft(); openObjective();
    fireEvent.click(screen.getByRole('link', { name: /Start new request/ }));
    expect(objectiveRegion()).toBeNull();
    editContext(); expect(screen.getByLabelText('Requested date (optional)')).toHaveValue('');
    expect(pendingLocation()).toBeNull();
    // Recent requests are listed by their saved first message, not by a raw ID.
    fireEvent.click(screen.getByRole('link', { name: 'The sink leaks' }));
    await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toBeEnabled());
    editContext(); expect(screen.getByLabelText('Requested date (optional)')).toHaveValue('');
    expect(posts()).toHaveLength(0);
  });

  it('renders server card order and keeps current service details open when AI evidence expires', async () => {
    const card = recommendation(); card.expires_at = new Date(Date.now() + 3000).toISOString();
    saved = page(grounded([card, recommendation('Second provider', 2)]));
    await mount();
    expect(screen.getAllByRole('article', { name: /provider:|Ada Plumbing:/ })[0]).toHaveAccessibleName('Ada Plumbing: Ada Plumbing sink repair');
    fireEvent.click(screen.getAllByRole('button', { name: 'View current service' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Request a Quote' }));
    expect(screen.getByLabelText('Preferred date')).toBeInTheDocument(); expect(serviceRequestsApi.create).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/AI match out of date/)).toBeInTheDocument(), { timeout: 4500 });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'View current service' })[0]).toBeEnabled();
    expect(serviceRequestsApi.create).not.toHaveBeenCalled();
  });

  it('keeps independently loaded current service details open when AI location authority changes', async () => {
    saved = page(grounded()); await mount(); fireEvent.click(screen.getByRole('button', { name: 'View current service' }));
    await screen.findByRole('dialog');
    // A healthy page has no manual reload; the next admitted turn reads the changed saved authority.
    saved = { ...saved, task_state: { ...saved.task_state, metadata: { ...saved.task_state.metadata, location_authority: { status: 'pending', revision: 2 } } } };
    submit = () => json(turn(grounded()));
    await send('Is this provider still available?');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'View current service' }).every(button => !(button as HTMLButtonElement).disabled)).toBe(true);
  });

  it('keeps historical AI cards visible with access to their current public listings after a new user turn', async () => {
    saved = page(grounded()); await mount();
    expect(screen.getByRole('button', { name: 'View current service' })).toBeEnabled();
    submit = () => {
      const previous = saved.messages;
      const next = page();
      const nextTurnId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      next.messages = [...previous, ...next.messages.map((m, i) => ({ ...m, id: i ? '99999999-9999-4999-8999-999999999999' : nextTurnId, turn_id: nextTurnId, sequence_no: String(i + 3) }))];
      saved = next; return json({ ...turn(), turn_id: nextTurnId });
    };
    await send('What else should I clarify?');
    expect(screen.getByText('Ada Plumbing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View current service' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'View current service' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Current sink repair listing');
  });

  it('submits an explicitly reviewed quote with the original provider/service identity', async () => {
    vi.mocked(serviceRequestsApi.create).mockResolvedValue({ serviceRequest: { id: turnId } } as Awaited<ReturnType<typeof serviceRequestsApi.create>>);
    const card = recommendation(); saved = page(grounded([card])); await mount();
    fireEvent.click(screen.getByRole('button', { name: 'View current service' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Request a Quote' }));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Preferred date'), '2035-01-10');
    await user.click(screen.getByRole('radio', { name: '09:00–12:00' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Choose test location' }));
    await user.click(screen.getByRole('button', { name: 'Continue to Review' }));
    expect(serviceRequestsApi.create).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Submit Request' }));
    await waitFor(() => expect(serviceRequestsApi.create).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Quote request submitted')).toBeInTheDocument();
    expect(vi.mocked(serviceRequestsApi.create).mock.calls[0][0]).toMatchObject({ categoryId: card.service.category.id, providerId: card.provider_id, serviceId: card.service_id });
    expect(posts()).toHaveLength(0);
  });

  it('consumes the existing Pricing quote handoff once, including when routing a newly created conversation', async () => {
    pricing = true;
    const context: AiContext = {
      category_id: recommendation().service.category.id,
      objective_change: { action: 'replace', need_id: 'basic_service', description: 'Compare this quote.' }
    };
    await mount('/customer/assistant', { pricingSelection: { quote_id: turnId }, pricingContext: context });
    await screen.findByRole('region', { name: 'Synthetic Pricing development' });
    await send('Compare this quote.');
    expect(payload().pricing_selection).toEqual({ quote_id: turnId }); expect(payload().context).toEqual({ category_id: context.category_id });
    await send('Tell me more.'); expect(payload()).not.toHaveProperty('pricing_selection'); expect(payload().context).toBeNull();
  });

  it('does not silently drop a quote handoff before Pricing capability is available', async () => {
    render(<MemoryRouter initialEntries={[{ pathname: '/customer/assistant', state: { pricingSelection: { quote_id: turnId } } }]}>
      <Routes><Route path="/customer/assistant/:conversationId?" element={<AssistantPage />} /></Routes>
    </MemoryRouter>);
    expect(await screen.findByText(/Quote comparison is not ready/)).toBeInTheDocument();
    expect(screen.getByLabelText('Your service request or reply')).toBeDisabled();
    expect(posts()).toHaveLength(0);
    fireEvent.click(screen.getByRole('link', { name: /Start new request/ }));
    await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toBeEnabled());
    await send(); expect(payload()).not.toHaveProperty('pricing_selection');
  });

  it('does not replay an admitted quote/location handoff after canonical page remount', async () => {
    pricing = true;
    const context: AiContext = {
      category_id: recommendation().service.category.id,
      location: { location_id: '88888888-8888-4888-8888-888888888888', precision: 'area_centre' }
    };
    const view = await mount('/customer/assistant', {
      pricingSelection: { quote_id: turnId }, pricingContext: context,
      assistantDraft: 'Compare this quote.',
      assistantLocation: { latitude: 40.99, longitude: 29.029, label: 'Kadıköy, Istanbul' },
      returnTo: '/customer/requests/original',
    });
    await send('Compare this quote.');
    expect(payload().pricing_selection).toEqual({ quote_id: turnId });
    expect(payload().context).toHaveProperty('category_id', context.category_id);
    expect(payload().context).toHaveProperty('location');
    await waitFor(() => {
      expect(routeSnapshot().pathname).toBe(`/customer/assistant/${conversationId}`);
      expect(routeSnapshot().state).toEqual({ returnTo: '/customer/requests/original' });
    });
    const canonical = routeSnapshot();
    // Keep unrelated navigation state while removing every one-time input.
    view.unmount();
    await mount(canonical.pathname, canonical.state);
    expect(posts()).toHaveLength(1);
    await send('Tell me more about the service.');
    expect(payload().context).toBeNull();
    expect(payload()).not.toHaveProperty('pricing_selection');
  });

  it('does not replay an admitted handoff when restoring browser history', async () => {
    pricing = true;
    await mount('/customer/assistant', {
      pricingSelection: { quote_id: turnId },
      pricingContext: {
        category_id: recommendation().service.category.id,
        location: { location_id: '88888888-8888-4888-8888-888888888888', precision: 'area_centre' }
      }
    });
    await send('Compare this quote.');
    fireEvent.click(screen.getByRole('button', { name: 'Leave Assistant for history test' }));
    expect(screen.queryByLabelText('Your service request or reply')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Restore previous history entry' }));
    await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toBeEnabled());
    expect(posts()).toHaveLength(1);
    await send('Continue this conversation.');
    expect(payload().context).toBeNull();
    expect(payload()).not.toHaveProperty('pricing_selection');
  });

  it('preserves the exact handoff receipt on uncertain delivery while clearing restorable route drafts', async () => {
    pricing = true;
    let attempt = 0;
    submit = () => { if (++attempt === 1) throw new TypeError('Synthetic lost response'); return json(turn()); };
    await mount('/customer/assistant', {
      pricingSelection: { quote_id: turnId },
      pricingContext: {
        category_id: recommendation().service.category.id,
        location: { location_id: '88888888-8888-4888-8888-888888888888', precision: 'area_centre' }
      }
    });
    draft('Compare this quote.');
    fireEvent.click(screen.getByRole('button', { name: SEND }));
    const retry = await screen.findByRole('button', { name: 'Try again' });
    await waitFor(() => {
      expect(routeSnapshot().pathname).toBe(
        `/customer/assistant/${conversationId}`,
      );
      expect(routeSnapshot().state).toBeNull();
    });
    expect(payload().pricing_selection).toEqual({ quote_id: turnId });
    expect(payload().context.location).toHaveProperty('location_id');
    fireEvent.click(retry);
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(payload(1)).toEqual(payload(0));
    await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toBeEnabled());
    await send('Continue please.');
    expect(payload().context).toBeNull();
    expect(payload()).not.toHaveProperty('pricing_selection');
  });

  it('clears one-time state for a handoff submitted to an existing canonical conversation', async () => {
    pricing = true;
    const view = await mount(`/customer/assistant/${conversationId}`, {
      pricingSelection: { quote_id: turnId },
      pricingContext: { category_id: recommendation().service.category.id }
    });
    await send('Compare this quote.');
    expect(payload().pricing_selection).toEqual({ quote_id: turnId });
    await waitFor(() => expect(routeSnapshot().state).toBeNull());
    const canonical = routeSnapshot();
    view.unmount();
    await mount(canonical.pathname, canonical.state);
    await send('Ordinary follow-up.');
    expect(payload().context).toBeNull();
    expect(payload()).not.toHaveProperty('pricing_selection');
  });

  it.each(['reload', 'back_forward'])('ignores legacy raw canonical route drafts on document %s', async type => {
    pricing = true;
    mockDocumentNavigation(type);
    await mount(`/customer/assistant/${conversationId}`, {
      pricingSelection: { quote_id: turnId },
      pricingContext: {
        category_id: recommendation().service.category.id,
        location: { location_id: '88888888-8888-4888-8888-888888888888', precision: 'area_centre' }
      },
      assistantLocation: { latitude: 40.99, longitude: 29.029, label: 'Old location' },
      assistantDraft: 'Old quote question', returnTo: '/customer/requests/original',
    });
    expect(posts()).toHaveLength(0);
    await waitFor(() => expect(routeSnapshot().state).toEqual({ returnTo: '/customer/requests/original' }));
    expect(screen.getByLabelText('Your service request or reply')).toHaveValue('');
    editContext();
    expect(pendingLocation()).toBeNull();
    await send('An ordinary follow-up after restoring the conversation.');
    expect(payload().context).toBeNull();
    expect(payload()).not.toHaveProperty('pricing_selection');
  });

  it('accepts a fresh Pricing navigation even when the document was previously reloaded', async () => {
    pricing = true;
    mockDocumentNavigation('reload');
    await mount('/customer/assistant');
    fireEvent.click(screen.getByRole('button', { name: 'Leave Assistant for history test' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open a fresh Pricing handoff' }));
    await screen.findByRole('region', { name: 'Synthetic Pricing development' });
    await waitFor(() => expect(screen.getByLabelText('Your service request or reply')).toBeEnabled());
    await send('Compare my newly selected quote.');
    expect(payload().pricing_selection).toEqual({ quote_id: turnId });
    expect(payload().context).toEqual({ category_id: recommendation().service.category.id });
    await waitFor(() => expect(routeSnapshot().state).toBeNull());
  });
});
