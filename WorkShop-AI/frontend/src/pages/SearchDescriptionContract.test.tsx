import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AssistantPage } from './AssistantPage';
import { useAuth } from '../auth/AuthContext';
import { clearApiCache, configureTokenStore } from '../api/client';
import { conversationId, grounded, page, recommendation } from '../test/aiV3Fixtures';

// Only auth is mocked. Synthetic GETs exercise the real client, strict protocol,
// history, factual adapter and unchanged Marketplace modal. Every write is denied.
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
const fetchMock = vi.fn<typeof fetch>();
const description = '[TEST] Provider-reported faucet repairs. <b>Plain listing text</b>.';
let saved: ReturnType<typeof page>;
beforeEach(() => {
  clearApiCache(); fetchMock.mockReset();
  configureTokenStore({ getAccessToken: () => 'synthetic-only', getRefreshToken: () => null, setSession: vi.fn(), clear: vi.fn() });
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer-a', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  fetchMock.mockImplementation(async (url, init) => {
    const path = String(url);
    if ((init?.method ?? 'GET') !== 'GET') throw new Error('Unexpected automatic write: ' + path);
    const body = path.includes('/ai-v3/conversations/') ? { data: saved }
      : path.includes('/categories') ? { categories: [] }
        : path.includes('/locations') ? { locations: [] } : undefined;
    if (!body) throw new Error('Unexpected synthetic HTTP: ' + path);
    return new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); clearApiCache(); });
function mount() {
  return render(<MemoryRouter initialEntries={[`/customer/assistant/${conversationId}`]}><Routes><Route path="/customer/assistant/:conversationId" element={<AssistantPage />} /></Routes></MemoryRouter>);
}
it.each([true, false])('recovers a saved card with description present=%s and opens details without writes', async present => {
  const card = recommendation(); card.availability = null;
  if (present) card.service.description = description;
  saved = page(grounded([card]));
  mount(); const u = userEvent.setup();
  const details = await screen.findByRole('button', { name: 'View details' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await u.click(details);
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent(present ? description : 'Ask the provider for service details and a quote.');
  if (present) {
    expect(dialog).not.toHaveTextContent('Ask the provider for service details and a quote.');
    expect(dialog.querySelector('b')).toBeNull(); // Provider text is never rendered as HTML.
    expect(dialog).not.toHaveTextContent(card.rationales[0].text);
  }
  expect(dialog).toHaveTextContent(card.service.title);
  expect(dialog).toHaveTextContent('₺9,007,199,254,740,993.01');
  await u.click(within(dialog).getByRole('button', { name: 'Request a Quote' }));
  expect(screen.getByLabelText('Preferred date')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Submit Request' })).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url]) => new URL(String(url), 'http://synthetic.local').pathname === `/api/v1/ai-v3/conversations/${conversationId}`)).toBe(true);
  expect(fetchMock.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);
});
it('rejects malformed description at the HTTP boundary before enabling any recommendation action', async () => {
  const card = recommendation(); Object.assign(card.service, { description: null });
  saved = page(grounded([card])); mount();
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be displayed safely');
  expect(screen.queryByRole('button', { name: 'View details' })).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);
});
