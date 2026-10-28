import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SearchPage } from './SearchPage';
import { useAuth } from '../auth/AuthContext';
import { clearApiCache, configureTokenStore } from '../api/client';
import { conversation, conversationId, task } from '../test/aiV3Fixtures';
import type { ConversationPage, SubmitMessageInput, TaskResponse } from '../types/aiV3';

// "Selected" vs "sent" vs "saved" location, with a synthetic backend only.
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const kadikoy = { latitude: 41, longitude: 29, label: 'Kadikoy, Istanbul', precision: 'area_centre' };
const askLocation: TaskResponse = { status: 'clarification', clarification: { question: 'Which city or district is this service needed in?', missing_fields: ['location_ref'], options: [] },
  message: 'Please answer the task question to continue.', next_action: 'answer_clarification', task_revision: 1, metadata: { schema_version: 'ai-v3-phase3-decision-v1', prompt_version: null } };
let saved: ConversationPage;
let posts: SubmitMessageInput[];
let confirmOn: (input: SubmitMessageInput) => boolean;
// Controls for the next message POST: hold it until released, honour abort, or fail it once.
let hold: { released: Promise<void>; honourAbort: boolean } | null;
let failNext: boolean;

function reply(input: SubmitMessageInput) {
  const n = posts.length, id = `88888888-8888-4888-8888-${String(n).padStart(12, '0')}`, answer = `99999999-9999-4999-8999-${String(n).padStart(12, '0')}`;
  saved = structuredClone(saved);
  saved.state_revision++;
  const t = saved.task_state;
  t.metadata.revision = saved.state_revision;
  const point = input.context?.location;
  if (point && confirmOn(input)) {
    t.location_ref = `point-${n}`;
    t.metadata.location = { ref: t.location_ref, source: 'user_selected_coordinates', source_id: null, precision: 'area_centre', latitude: point.latitude!, longitude: point.longitude!, country_code: 'TR', city: 'Istanbul', district: 'Kadikoy' };
    t.metadata.field_status.location_ref = 'user_confirmed';
    t.metadata.location_authority = { status: 'active', revision: n };
  } else if (point) t.metadata.location_authority = { status: 'pending', revision: n };
  const active = t.metadata.location_authority?.status === 'active';
  const response: TaskResponse = active ? { ...askLocation, clarification: { question: 'Is the leak coming from a tap or from the drain?', missing_fields: ['category_ids', 'problem_description'], options: ['Tap', 'Drain', 'Not sure'] }, task_revision: saved.state_revision }
    : { ...askLocation, task_revision: saved.state_revision };
  t.metadata.pending_clarification = { assistant_message_id: answer, missing_fields: response.clarification!.missing_fields, question: response.clarification!.question };
  const at = '2035-01-01T00:00:00Z';
  saved.messages = [...saved.messages,
    { id, turn_id: id, sequence_no: String(saved.messages.length + 1), role: 'user', text: input.text, response: null, status: 'completed', error_code: null, created_at: at, finished_at: at },
    { id: answer, turn_id: id, sequence_no: String(saved.messages.length + 2), role: 'assistant', text: null, response, status: null, error_code: null, created_at: at, finished_at: at }];
  return json({ data: { conversation_id: conversationId, turn_id: id, status: 'completed', error_code: null, response } });
}
beforeEach(() => {
  clearApiCache(); posts = []; confirmOn = () => false; hold = null; failNext = false;
  saved = { ...conversation, state_revision: 0, task_state: structuredClone(task), messages: [], next_cursor: null };
  configureTokenStore({ getAccessToken: () => 'synthetic-only', getRefreshToken: () => null, setSession: vi.fn(), clear: vi.fn() });
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer-a', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url, init) => {
    const path = String(url);
    if (path.includes('/location-suggestions?')) return json({ suggestions: [{ placeId: 'p', label: 'Kadikoy, Istanbul', mainText: 'Kadikoy', secondaryText: 'Istanbul', latitude: 41, longitude: 29, resultType: 'suburb' }] });
    if (path.includes('/categories')) return json({ categories: [] });
    if (path.includes('/locations')) return json({ locations: [] });
    if (path.endsWith('/ai-v3/conversations') && init?.method === 'POST') return json({ data: { ...conversation, state_revision: 0, task_state: structuredClone(task) } }, 201);
    if (path.includes('/ai-v3/conversations/') && init?.method === 'POST') {
      const input = JSON.parse(init.body as string) as SubmitMessageInput; posts.push(input);
      if (failNext) { failNext = false; throw new TypeError('Synthetic network failure'); }
      if (hold) {
        const { released, honourAbort } = hold; hold = null;
        await new Promise<void>((resolve, reject) => {
          void released.then(resolve);
          if (honourAbort) init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        });
      }
      return reply(input);
    }
    if (path.includes('/ai-v3/conversations/')) return json({ data: saved });
    if (path.includes('/ai-v3/pricing-capabilities')) return json({ data: { enabled: false } });
    throw new Error('Unexpected synthetic HTTP path: ' + path);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); clearApiCache(); });

async function openWithLocation() {
  render(<MemoryRouter initialEntries={[`/customer/search?aiConversationId=${conversationId}`]}><SearchPage /></MemoryRouter>);
  await screen.findByText(/This conversation currently has no saved messages/);
  const input = screen.getByRole('combobox', { name: 'Search location' }), u = userEvent.setup();
  await u.type(input, 'Kad');
  const option = await within(input.closest('.location-autocomplete') as HTMLElement).findByRole('option', { name: /Kadikoy/ });
  await u.click(within(option).getByRole('button'));
}
async function send(text: string) {
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Your service request or reply'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  });
}

it('a sent but unsaved location is not shown as done, and the location question offers the selected location', async () => {
  await openWithLocation();
  expect(screen.getByText(/will accompany your next AI message/)).toBeInTheDocument();
  await send('I need a plumber to fix my leaking kitchen sink');
  expect(posts[0].context).toEqual({ location: kadikoy });
  await screen.findByText('Which city or district is this service needed in?');
  expect(screen.getByText(/was sent but is not saved yet/)).toBeInTheDocument();
  const needed = screen.getByRole('region', { name: 'Location needed' });

  confirmOn = input => input.text === 'Use this service location';
  await act(async () => fireEvent.click(within(needed).getByRole('button', { name: 'Use selected location: Kadikoy, Istanbul' })));
  expect(posts[1]).toMatchObject({ text: 'Use this service location', context: { location: kadikoy } });
  await screen.findByText('Is the leak coming from a tap or from the drain?');
  expect(screen.getByText(/is saved for this conversation/)).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Location needed' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Include selected location in next message' })).not.toBeInTheDocument();

  // The saved location is kept by the server; the next reply does not resend it.
  await send('My kitchen tap leaks.');
  expect(posts[2].context).toBeNull();
});

it('confirming the selected location keeps an unsent draft in the reply box', async () => {
  await openWithLocation();
  await send('I need a plumber to fix my leaking kitchen sink');
  const needed = await screen.findByRole('region', { name: 'Location needed' });
  const draft = 'It is urgent, water is on the floor';
  fireEvent.change(screen.getByLabelText('Your service request or reply'), { target: { value: draft } });

  confirmOn = input => input.text === 'Use this service location';
  await act(async () => fireEvent.click(within(needed).getByRole('button', { name: 'Use selected location: Kadikoy, Istanbul' })));
  await screen.findByText(/is saved for this conversation/);
  expect(posts[1]).toMatchObject({ text: 'Use this service location', context: { location: kadikoy } });
  expect(screen.getByLabelText('Your service request or reply')).toHaveValue(draft);
});

it.each([false, true])('a New search during a pending confirmation keeps the new draft (old request aborted: %s)', async honourAbort => {
  await openWithLocation();
  await send('I need a plumber to fix my leaking kitchen sink');
  const needed = await screen.findByRole('region', { name: 'Location needed' });
  fireEvent.change(screen.getByLabelText('Your service request or reply'), { target: { value: 'old draft' } });
  let release!: () => void;
  hold = { released: new Promise<void>(resolve => { release = resolve; }), honourAbort };
  confirmOn = () => true;
  await act(async () => fireEvent.click(within(needed).getByRole('button', { name: /Use selected location/ })));
  expect(posts[1].text).toBe('Use this service location');

  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'New search' })); await new Promise(resolve => setTimeout(resolve, 50)); });
  const composer = document.getElementById('service-search') as HTMLInputElement;
  expect(composer).toHaveValue('');
  fireEvent.change(composer, { target: { value: 'new search draft' } });
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(composer).toHaveValue('new search draft');
});

it('a failed confirmation restores the draft, and retry resends the frozen confirmation unchanged', async () => {
  await openWithLocation();
  await send('I need a plumber to fix my leaking kitchen sink');
  const needed = await screen.findByRole('region', { name: 'Location needed' });
  fireEvent.change(screen.getByLabelText('Your service request or reply'), { target: { value: 'old draft' } });
  failNext = true;
  await act(async () => fireEvent.click(within(needed).getByRole('button', { name: /Use selected location/ })));
  const composer = screen.getByLabelText('Your service request or reply');
  await screen.findByRole('button', { name: 'Retry same request' });
  expect(composer).toHaveValue('old draft');

  confirmOn = () => true;
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry same request' })));
  await screen.findByText(/is saved for this conversation/);
  expect(posts[2]).toEqual(posts[1]);
  expect(posts[2]).toMatchObject({ text: 'Use this service location', context: { location: kadikoy } });
  expect(composer).toHaveValue('old draft');
});

it('asks the user to choose a location when nothing is selected', async () => {
  render(<MemoryRouter initialEntries={[`/customer/search?aiConversationId=${conversationId}`]}><SearchPage /></MemoryRouter>);
  await screen.findByText(/This conversation currently has no saved messages/);
  expect(screen.getByText(/Choose a service location from the suggestions/)).toBeInTheDocument();
  await send('I need a plumber to fix my leaking kitchen sink');
  expect(posts[0].context).toBeNull();
  const needed = await screen.findByRole('region', { name: 'Location needed' });
  expect(needed).toHaveTextContent('Choose a location above');
  expect(within(needed).queryByRole('button')).not.toBeInTheDocument();
});

it('a reselected location is sent again only after it changes', async () => {
  await openWithLocation();
  confirmOn = () => true;
  await send('I need a plumber in Kadikoy. My kitchen tap leaks.');
  await screen.findByText(/is saved for this conversation/);
  await send('Is it urgent?');
  expect(posts[1].context).toBeNull();
  const input = screen.getByRole('combobox', { name: 'Search location' }), u = userEvent.setup();
  await u.clear(input); await u.type(input, 'Kad');
  const option = await within(input.closest('.location-autocomplete') as HTMLElement).findByRole('option', { name: /Kadikoy/ });
  await u.click(within(option).getByRole('button'));
  expect(screen.getByText(/will accompany your next AI message/)).toBeInTheDocument();
  await send('Use the location I just picked');
  expect(posts[2].context).toEqual({ location: kadikoy });
});
