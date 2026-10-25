import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SearchPage } from './SearchPage';
import { useAuth } from '../auth/AuthContext';
import { clearApiCache, configureTokenStore } from '../api/client';
import { clarification, conversation, conversationId, page, task, turnId } from '../test/aiV3Fixtures';
import type { ConversationPage, SubmitMessageInput } from '../types/aiV3';

// Only auth is mocked: requests use the real shared client, V3 API and strict DTO
// parser. Synthetic HTTP supplies admission separately from authoritative GET.
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const selectedLocation = { latitude: 41, longitude: 29, label: 'Kadikoy, Istanbul', precision: 'area_centre' };
const selectedSchedule = { starts_at: '2035-01-10T10:00:00+03:00', ends_at: '2035-01-10T11:00:00+03:00', timezone: 'Europe/Istanbul' };
const selectedContext = { location: selectedLocation, ...selectedSchedule };
const oldSchedule = { starts_at: '2035-01-12T08:00:00+03:00', ends_at: '2035-01-12T09:00:00+03:00', timezone: 'Europe/Istanbul' };
type Failure = 'failed' | 'interrupted';
let saved: ConversationPage;
let posts: SubmitMessageInput[];
let wireBodies: string[];
let getCount: number;
let initialStatus: number;
let terminal: Failure;
let failureCode: string;
let loseRecovery: boolean;
let returnFailedReplay: boolean;
let deferCommittedGet: boolean;
let releaseCommittedGet: (() => void) | undefined;

function basePage(): ConversationPage {
  const t = structuredClone(task);
  Object.assign(t, oldSchedule, { location_ref: 'synthetic-existing-location-ref' });
  Object.assign(t.metadata.field_status, { location_ref: 'user_confirmed', starts_at: 'user_confirmed', ends_at: 'user_confirmed', timezone: 'user_confirmed' });
  t.metadata.revision = 7;
  t.metadata.location = { ref: t.location_ref!, source: 'user_selected_coordinates', source_id: null, precision: 'area_centre', latitude: 41.04, longitude: 29.01, country_code: 'TR', city: 'Istanbul', district: 'Besiktas' };
  return { ...conversation, state_revision: 7, task_state: t, messages: [], next_cursor: null };
}
function failedPage(): ConversationPage {
  return { ...saved, messages: [{ ...page().messages[0], text: posts[0].text, status: terminal, error_code: failureCode, finished_at: '2035-01-01T00:00:01Z' }] };
}
function completeNext(input: SubmitMessageInput): Response {
  const id = `88888888-8888-4888-8888-${String(posts.length).padStart(12, '0')}`;
  // Synthetic Backend finalization: only this HTTP adapter changes its saved
  // task fixture. Admission above never changes the committed task/revision.
  saved = structuredClone(saved);
  const context = input.context;
  if (context?.location?.latitude != null && context.location.longitude != null) {
    saved.task_state.location_ref = `synthetic-server-bound-location-${posts.length}`;
    saved.task_state.metadata.location = { ref: saved.task_state.location_ref, source: 'user_selected_coordinates', source_id: null, latitude: context.location.latitude, longitude: context.location.longitude, precision: context.location.precision, country_code: 'TR', city: 'Istanbul', district: 'Kadikoy' };
    saved.task_state.metadata.field_status.location_ref = 'user_confirmed'; saved.state_revision++;
  }
  if (context?.starts_at && context.ends_at && context.timezone) {
    Object.assign(saved.task_state, { starts_at: context.starts_at, ends_at: context.ends_at, timezone: context.timezone });
    Object.assign(saved.task_state.metadata.field_status, { starts_at: 'user_confirmed', ends_at: 'user_confirmed', timezone: 'user_confirmed' }); saved.state_revision++;
  }
  saved.task_state.metadata.revision = saved.state_revision;
  const response = { ...clarification, task_revision: saved.state_revision };
  const prior = saved.messages.length ? saved.messages : failedPage().messages;
  const sequence = prior.length + 1;
  saved.task_state.metadata.pending_clarification = { assistant_message_id: `99999999-9999-4999-8999-${String(posts.length).padStart(12, '0')}`, missing_fields: ['category_ids', 'problem_description'], question: clarification.clarification!.question };
  saved = { ...saved, messages: [...prior,
    { ...page().messages[0], id, turn_id: id, sequence_no: String(sequence), text: input.text },
    { ...page().messages[1], id: `99999999-9999-4999-8999-${String(posts.length).padStart(12, '0')}`, turn_id: id, sequence_no: String(sequence + 1), response }],
  };
  return json({ data: { conversation_id: conversationId, turn_id: id, status: 'completed', error_code: null, response } });
}
beforeEach(() => {
  clearApiCache(); fetchMock.mockReset(); saved = basePage(); posts = []; wireBodies = []; getCount = 0;
  initialStatus = 503; terminal = 'failed'; failureCode = 'AI_V3_UNAVAILABLE'; loseRecovery = false; returnFailedReplay = false; deferCommittedGet = false; releaseCommittedGet = undefined;
  configureTokenStore({ getAccessToken: () => 'synthetic-only', getRefreshToken: () => null, setSession: vi.fn(), clear: vi.fn() });
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer-a', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  fetchMock.mockImplementation(async (url, init) => {
    const path = String(url);
    if (path.includes('/location-suggestions?')) return json({ suggestions: [{ placeId: 'external-place', label: 'Kadikoy, Istanbul', mainText: 'Kadikoy', secondaryText: 'Istanbul', latitude: 41, longitude: 29, resultType: 'suburb' }] });
    if (path.includes('/categories')) return json({ categories: [] });
    if (path.includes('/locations')) return json({ locations: [] });
    if (path.includes('/ai-v3/conversations/') && init?.method === 'POST') {
      wireBodies.push(init.body as string); const input = JSON.parse(init.body as string) as SubmitMessageInput; posts.push(input);
      if (posts.length === 1) {
        if (initialStatus === 202) return json({ data: { conversation_id: conversationId, turn_id: turnId, status: 'processing', error_code: null, response: null } }, 202);
        return json({ error: { code: failureCode, message: 'Admitted turn did not complete', details: { conversation_id: conversationId, turn_id: turnId } } }, initialStatus);
      }
      if (returnFailedReplay && posts.length === 2) return json({ data: { conversation_id: conversationId, turn_id: turnId, status: terminal, error_code: failureCode, response: null } });
      return completeNext(input);
    }
    if (path.includes('/ai-v3/conversations/')) {
      getCount++;
      if (posts.length > 1 && deferCommittedGet) { deferCommittedGet = false; await new Promise<void>(resolve => { releaseCommittedGet = resolve; }); }
      if (posts.length === 1 && loseRecovery) { loseRecovery = false; throw new TypeError('Synthetic lost recovery'); }
      if (posts.length && saved.messages.length === 0) saved = failedPage();
      return json({ data: saved });
    }
    throw new Error('Unexpected synthetic HTTP path: ' + path);
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); clearApiCache(); });
async function selectInputs() {
  render(<MemoryRouter initialEntries={[`/customer/search?aiConversationId=${conversationId}`]}><SearchPage /></MemoryRouter>);
  await screen.findByText(/This conversation currently has no saved messages/);
  const input = screen.getByRole('combobox', { name: 'Search location' }); const u = userEvent.setup();
  await u.type(input, 'Kad');
  const option = await within(input.closest('.location-autocomplete') as HTMLElement).findByRole('option', { name: /Kadikoy/ });
  await u.click(within(option).getByRole('button')); expect(input).toHaveValue('Kadikoy, Istanbul');
  for (const [name, value] of [['Requested date', '2035-01-10'], ['Requested start time', '10:00'], ['Requested end time', '11:00'], ['Service timezone', 'Europe/Istanbul']]) {
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  }
}
async function send(text: string) {
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Your service request or reply'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  });
}
async function failAdmittedTurn() {
  await selectInputs();
  if (initialStatus === 202) vi.useFakeTimers();
  await send('Use my selected destination and interval');
  if (initialStatus === 202) {
    expect(screen.getByText('Your AI turn is processing…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    vi.useRealTimers();
  }
  if (initialStatus !== 202) {
    // Main deliberately requires an explicit read after an error; admission is not commitment.
    expect(getCount).toBe(1);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reload saved conversation' })));
  }
  expect(screen.getByText(/This saved turn did not complete/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Send reply' })).toBeEnabled();
  expect(posts).toHaveLength(1); expect(posts[0].context).toEqual(selectedContext);
  expect(getCount).toBeGreaterThan(1); expect(saved.task_state).toEqual(basePage().task_state);
}
const cases = [
  [202, 'failed', 'AI_V3_UNAVAILABLE'], [202, 'failed', 'AI_V3_TIMEOUT'], [202, 'interrupted', 'AI_V3_INTERRUPTED'],
  [503, 'failed', 'AI_V3_UNAVAILABLE'], [504, 'failed', 'AI_V3_TIMEOUT'],
] as const;
it.each(cases)('keeps admitted %s -> %s/%s inputs distinct from committed state and requires explicit inclusion', async (status, outcome, code) => {
  initialStatus = status; terminal = outcome; failureCode = code;
  await failAdmittedTurn();
  expect(screen.getByRole('combobox', { name: 'Search location' })).toHaveValue('Kadikoy, Istanbul');
  expect(screen.getByLabelText('Requested date')).toHaveValue('2035-01-10');
  const authoritative = screen.getByRole('region', { name: 'Saved service details' });
  expect(authoritative).toHaveTextContent('Besiktas'); expect(authoritative.querySelector('time')).toHaveAttribute('datetime', oldSchedule.starts_at);
  const warning = screen.getByRole('region', { name: 'Unconfirmed service drafts' }); expect(warning).toHaveTextContent('form values are drafts');
  expect(screen.queryByRole('button', { name: 'Retry same request' })).not.toBeInTheDocument();
  await send('Explain the saved service details');
  expect(posts[1].context).toBeNull(); expect(posts[1].expected_revision).toBe(7);
  expect(screen.getByRole('region', { name: 'Unconfirmed service drafts' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Include selected location in next message' }));
  fireEvent.click(screen.getByRole('button', { name: 'Include displayed schedule in next message' }));
  expect(posts).toHaveLength(2);
  await send('Apply these reviewed drafts');
  expect(posts[2].context).toEqual(selectedContext); expect(posts[2].expected_revision).toBe(7);
  expect(posts[2].client_request_id).not.toBe(posts[0].client_request_id);
  // A new successful turn is followed by an authoritative GET of its commit.
  expect(saved.state_revision).toBe(9); expect(saved.task_state.metadata.location?.district).toBe('Kadikoy');
  expect(screen.getByRole('region', { name: 'Saved service details' })).toHaveTextContent('Kadikoy');
  expect(screen.getByRole('region', { name: 'Saved service details' }).querySelector('time')).toHaveAttribute('datetime', selectedSchedule.starts_at);
  expect(screen.getByText(/Form values are drafts. Only saved service details/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Include selected location in next message' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Include displayed schedule in next message' })).toBeEnabled();
});

it.each(['location', 'schedule'])('includes only the explicitly reselected %s draft after admitted failure', async field => {
  await failAdmittedTurn();
  const label = field === 'location' ? 'Include selected location in next message' : 'Include displayed schedule in next message';
  fireEvent.click(screen.getByRole('button', { name: label })); await send('Include only the reviewed field');
  expect(posts[1].context).toEqual(field === 'location' ? { location: selectedLocation } : selectedSchedule);
  expect(screen.getByRole('region', { name: 'Unconfirmed service drafts' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: field === 'location' ? 'Include displayed schedule in next message' : 'Include selected location in next message' })).toBeInTheDocument();
});

it('preserves newer corrections made while an admitted 202 is processing', async () => {
  initialStatus = 202; await selectInputs(); vi.useFakeTimers(); await send('Use the selected drafts');
  fireEvent.change(screen.getByLabelText('Requested date'), { target: { value: '2035-01-11' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); }); vi.useRealTimers();
  expect(screen.getByLabelText('Requested date')).toHaveValue('2035-01-11');
  expect(screen.queryByRole('button', { name: 'Include displayed schedule in next message' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Include selected location in next message' })); await send('Apply the corrected interval and reviewed location');
  expect(posts[1].context).toEqual({ location: selectedLocation, ...selectedSchedule, starts_at: '2035-01-11T10:00:00+03:00', ends_at: '2035-01-11T11:00:00+03:00' });
});

it('keeps the admitted 503 transport receipt byte-equivalent through lost GET and retry, without overwriting newer drafts', async () => {
  await selectInputs(); loseRecovery = true; returnFailedReplay = true;
  await send('Use the selected drafts'); expect(screen.getByRole('button', { name: 'Retry same request' })).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Requested date'), { target: { value: '2035-01-11' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry same request' })));
  expect(wireBodies[1]).toBe(wireBodies[0]); expect(posts[1]).toEqual(posts[0]);
  expect(screen.getByLabelText('Requested date')).toHaveValue('2035-01-11');
  expect(screen.getByRole('region', { name: 'Unconfirmed service drafts' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Include displayed schedule in next message' })).not.toBeInTheDocument();
  await send('Use my corrected schedule');
  expect(posts[2].context).toEqual({ ...selectedSchedule, starts_at: '2035-01-11T10:00:00+03:00', ends_at: '2035-01-11T11:00:00+03:00' });
  expect(posts[2].client_request_id).not.toBe(posts[0].client_request_id);
});

it('uses a newly recovered authoritative revision and saved values instead of inferring commitment from an earlier receipt', async () => {
  await failAdmittedTurn();
  saved = { ...saved, state_revision: 11, task_state: { ...saved.task_state, starts_at: '2035-01-19T08:00:00+03:00', ends_at: '2035-01-19T09:00:00+03:00', metadata: { ...saved.task_state.metadata, revision: 11 } } };
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reload saved conversation' })));
  expect(screen.getByRole('region', { name: 'Saved service details' }).querySelector('time')).toHaveAttribute('datetime', '2035-01-19T08:00:00+03:00');
  expect(screen.getByLabelText('Requested date')).toHaveValue('2035-01-10');
  fireEvent.click(screen.getByRole('button', { name: 'Include displayed schedule in next message' }));
  await send('Apply the reviewed draft interval');
  expect(posts[1].expected_revision).toBe(11); expect(posts[1].context).toEqual(selectedSchedule);
  expect(saved.state_revision).toBe(12);
  expect(screen.getByRole('region', { name: 'Saved service details' }).querySelector('time')).toHaveAttribute('datetime', selectedSchedule.starts_at);
});

it('keeps last-loaded saved values while a newly admitted correction awaits authoritative GET', async () => {
  await failAdmittedTurn();
  fireEvent.click(screen.getByRole('button', { name: 'Include selected location in next message' }));
  fireEvent.click(screen.getByRole('button', { name: 'Include displayed schedule in next message' }));
  deferCommittedGet = true; await send('Apply reviewed drafts');
  expect(saved.state_revision).toBe(9); expect(releaseCommittedGet).toBeTypeOf('function');
  expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
  const authoritative = screen.getByRole('region', { name: 'Saved service details' });
  expect(authoritative).toHaveTextContent('Besiktas'); expect(authoritative.querySelector('time')).toHaveAttribute('datetime', oldSchedule.starts_at);
  expect(authoritative).toHaveTextContent('Recheck the conversation');
  await act(async () => releaseCommittedGet!());
  expect(screen.getByRole('region', { name: 'Saved service details' })).toHaveTextContent('Kadikoy');
  expect(screen.getByRole('region', { name: 'Saved service details' }).querySelector('time')).toHaveAttribute('datetime', selectedSchedule.starts_at);
});
