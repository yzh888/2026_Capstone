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
const description = '[TEST] Historical provider description.';
const currentDescription = '[TEST] Current faucet repairs. <b>Plain listing text</b>.';
let saved: ReturnType<typeof page>;
beforeEach(() => {
  clearApiCache(); fetchMock.mockReset();
  configureTokenStore({ getAccessToken: () => 'synthetic-only', getRefreshToken: () => null, setSession: vi.fn(), clear: vi.fn() });
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer-a', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  fetchMock.mockImplementation(async (url, init) => {
    const path = String(url);
    if ((init?.method ?? 'GET') !== 'GET') throw new Error('Unexpected automatic write: ' + path);
    const card = recommendation();
    const body = path.includes('/ai-v3/conversations/') ? { data: saved }
      : path.includes('/services/') ? { service: { id: card.service_id, providerId: card.provider_id,
        categoryId: card.service.category.id, title: 'Current public repair listing', description: currentDescription,
        priceMinor: 15000, currency: 'TRY', skills: [], status: 'active' } }
        : path.includes('/providers/') ? { provider: { id: card.provider_id, businessName: 'Current provider',
          ratingAverage: null, ratingCount: 0, verificationStatus: 'verified' } }
          : path.includes('/categories/') ? { category: { id: card.service.category.id, name: 'Plumbing', slug: 'plumbing', isActive: true } }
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
it.each([true, false])('opens the current listing with saved description present=%s and without writes', async present => {
  const card = recommendation(); card.availability = null;
  if (present) card.service.description = description;
  saved = page(grounded([card]));
  mount(); const u = userEvent.setup();
  const details = await screen.findByRole('button', { name: 'View current service' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await u.click(details);
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent(currentDescription);
  expect(dialog).not.toHaveTextContent(description);
  if (present) {
    expect(dialog.querySelector('b')).toBeNull(); // Provider text is never rendered as HTML.
    expect(dialog).not.toHaveTextContent(card.rationales[0].text);
  }
  expect(dialog).toHaveTextContent('Current public repair listing');
  expect(dialog).toHaveTextContent('₺150.00');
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
  expect(screen.queryByRole('button', { name: 'View current service' })).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);
});
