import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistantPage } from './AssistantPage';
import { aiV3Api } from '../api/aiV3';
import { ApiError } from '../api/client';
import { conversation, id, origin, page, result } from '../test/aiFixtures';
import i18n from '../i18n';
import { rememberConversation } from '../storage/aiRecent';
import type { PublicResponse } from '../types/aiV3';
const auth = vi.hoisted(() => ({ user: { id: 'account-a' } as { id: string } | null }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../api/aiV3', () => ({ aiV3Api: { pricingCapabilities: vi.fn().mockResolvedValue(null), create: vi.fn(), get: vi.fn(), submit: vi.fn(), remove: vi.fn() } }));
const locations = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('../api/locations', () => ({ locationsApi: locations }));
vi.mock('../components/search/LocationAutocomplete', () => ({ LocationAutocomplete: () => <span>Optional service location</span> }));
const response: PublicResponse = { status: 'clarification', message: 'Please answer the task question to continue.', next_action: 'answer_clarification', task_revision: 1, metadata: { prompt_version: null, schema_version: 'ai-v3-phase3-decision-v1' }, clarification: { question: 'How urgent is the work?', missing_fields: ['urgency'], options: ['Low', 'Normal', 'High'] } };
const saved = () => page([origin, { ...origin, id, role: 'assistant', sequence_no: '2', turn_id: origin.id, response }]);
function App({ route = '/customer/assistant' }: { route?: string }) {
  return <MemoryRouter initialEntries={[route]}><Routes><Route path="/customer/assistant/:conversationId?" element={<AssistantPage />} /></Routes></MemoryRouter>;
}
afterEach(() => cleanup());
beforeEach(() => { vi.resetAllMocks(); vi.mocked(aiV3Api.pricingCapabilities).mockResolvedValue(null); localStorage.clear(); auth.user = { id: 'account-a' }; vi.mocked(aiV3Api.create).mockResolvedValue(conversation); vi.mocked(aiV3Api.submit).mockResolvedValue({ ...result, response }); vi.mocked(aiV3Api.get).mockResolvedValue(saved()); });
describe('AI Assistant customer page', () => {
  it('opens empty without creating a conversation or fetching detail locations', () => {
    render(<App />); expect(screen.getByRole('heading', { name: 'What do you need help with?' })).toBeInTheDocument(); expect(aiV3Api.create).not.toHaveBeenCalled(); expect(locations.list).not.toHaveBeenCalled();
  });
  it('sends once, restores saved messages, and selecting a clarification only edits the draft', async () => {
    const user = userEvent.setup(); render(<App />);
    await user.type(screen.getByLabelText('Your service request or reply'), 'Need cleaning'); await user.click(screen.getByRole('button', { name: 'Find services' }));
    await screen.findByRole('button', { name: 'High' }); await user.click(screen.getByRole('button', { name: 'High' }));
    expect(screen.getByLabelText('Your service request or reply')).toHaveValue('High'); expect(aiV3Api.create).toHaveBeenCalledTimes(1); expect(aiV3Api.submit).toHaveBeenCalledTimes(1); expect(aiV3Api.get).toHaveBeenCalledTimes(1);
  });
  it('restores a direct URL and removes all private UI after account logout', async () => {
    // The first request also titles the conversation, so it can appear more than once.
    const ui = render(<App route={`/customer/assistant/${id}`} />); await screen.findAllByText('Need cleaning');
    auth.user = null; ui.rerender(<App route={`/customer/assistant/${id}`} />);
    expect(screen.queryAllByText('Need cleaning')).toHaveLength(0); expect(screen.queryByText('How urgent is the work?')).not.toBeInTheDocument();
  });
  it('ignores an old account response after switching accounts', async () => {
    let finish!: (value: ReturnType<typeof saved>) => void;
    vi.mocked(aiV3Api.get).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const ui = render(<App route={`/customer/assistant/${id}`} />);
    auth.user = { id: 'account-b' }; vi.mocked(aiV3Api.get).mockResolvedValue(page([])); ui.rerender(<App route={`/customer/assistant/${id}`} />);
    await act(async () => finish(saved())); await waitFor(() => expect(aiV3Api.get).toHaveBeenCalledTimes(2));
    expect(screen.queryAllByText('Need cleaning')).toHaveLength(0);
  });
  it('shows no-match guidance and keeps manual search available', async () => {
    const noMatch: PublicResponse = { status: 'no_match', clarification: null, recommendations: [], message: 'No eligible match was found under the current confirmed constraints.', next_action: 'manual_search', task_revision: 1, coverage: { basis: 'eligible_database_subset', search_complete: false }, caveats: [], metadata: { prompt_version: null, schema_version: 'ai-v3-phase4-decision-v1' } };
    vi.mocked(aiV3Api.get).mockResolvedValue(page([{ ...origin, id, role: 'assistant', sequence_no: '2', turn_id: origin.id, response: noMatch }]));
    render(<App route={`/customer/assistant/${id}`} />); await screen.findByText(noMatch.message);
    expect(screen.getByText(/Not every listing could be checked/)).toBeInTheDocument(); expect(screen.getByRole('link', { name: 'Browse services manually' })).toHaveAttribute('href', '/customer/search');
  });
});
it('keeps recommendation order, reference price precision and no-rating labels', async () => {
  const recommendation = {
    provider_id: id, service_id: id, rank: 1, business_name: 'First provider', experience_years: 3, verification_status: 'verified' as const,
    rating: { average: null, count: 0, label: 'No ratings yet' as const },
    service: { title: 'First service', category: { id, name: 'Cleaning', slug: 'cleaning' }, reference_price: { minor: '9007199254740993', currency: 'USD', semantics: 'reference' as const } },
    coverage: { city: 'Istanbul', district: null, country_code: 'TR', distance_km: 2, radius_km: 10, coverage: true as const, distance_basis: 'service_area_centre' as const, location_precision: 'area_centre' as const },
    availability: null, rationales: [{ need_id: 'basic_service', relation: 'possible_fit' as const, evidence_ids: [id], text: 'Matches the requested service type.' }],
    caveats: [], evidence_ids: [id], observed_at: conversation.created_at, expires_at: conversation.created_at,
  };
  const response: PublicResponse = { status: 'recommendations', clarification: null, recommendations: [recommendation, { ...recommendation, service_id: origin.id, rank: 2, business_name: 'Second provider', service: { ...recommendation.service, title: 'Second service' } }], message: 'Grounded provider options for your task. Reference prices require a quote.', task_revision: 1, next_action: 'contact_provider', coverage: { basis: 'eligible_database_subset', search_complete: true }, caveats: [], metadata: { schema_version: 'ai-v3-phase4-decision-v1', prompt_version: null } };
  vi.mocked(aiV3Api.get).mockResolvedValue(page([{ ...origin, id, role: 'assistant', sequence_no: '2', turn_id: origin.id, response }]));
  render(<App route={`/customer/assistant/${id}`} />);
  await screen.findByText('First provider');
  const cards = screen.getAllByRole('article', { name: /provider: .*service/ });
  expect(cards[0]).toHaveAccessibleName('First provider: First service'); expect(cards[1]).toHaveAccessibleName('Second provider: Second service');
  expect(screen.getAllByText('No ratings yet')).toHaveLength(2);
  expect(screen.getAllByText(/90.*071.*992.*547.*409.*93/)).toHaveLength(2);
  expect(locations.list).not.toHaveBeenCalled();
});

describe('AI Assistant in Turkish', () => {
  afterEach(async () => { await i18n.changeLanguage('en'); });

  it('shows the page, history labels and saved conversation in Turkish', async () => {
    await i18n.changeLanguage('tr');
    rememberConversation('account-a', id);
    render(<App route={`/customer/assistant/${id}`} />);
    await screen.findAllByText('Need cleaning');
    expect(screen.getByRole('heading', { name: 'Yapay Zekâ Asistanı' })).toBeInTheDocument();
    expect(screen.getByText('Son talepler')).toBeInTheDocument();
    // Recent requests are titled by the saved first request instead of a raw ID.
    expect(await screen.findByRole('link', { name: 'Need cleaning' })).toHaveAttribute('href', `/customer/assistant/${id}`);
    expect(screen.getByText('İş ne kadar acil?')).toBeInTheDocument();
  });

  it('switches language without resending turns, refetching history or losing the draft', async () => {
    const user = userEvent.setup(); render(<App />);
    await user.type(screen.getByLabelText('Your service request or reply'), 'Need cleaning'); await user.click(screen.getByRole('button', { name: 'Find services' }));
    await screen.findByRole('button', { name: 'High' }); await user.click(screen.getByRole('button', { name: 'High' }));
    await act(async () => { await i18n.changeLanguage('tr'); });
    expect(screen.getByLabelText('Hizmet talebiniz veya yanıtınız')).toHaveValue('High');
    expect(screen.getByRole('button', { name: 'Gönder' })).toBeInTheDocument();
    expect(screen.getByText('Son talepler')).toBeInTheDocument();
    expect(aiV3Api.create).toHaveBeenCalledTimes(1); expect(aiV3Api.submit).toHaveBeenCalledTimes(1); expect(aiV3Api.get).toHaveBeenCalledTimes(1);
  });

  it('translates a stored error notice after a language switch without retrying', async () => {
    vi.mocked(aiV3Api.get).mockRejectedValue(new ApiError('Missing', 404, 'AI_CONVERSATION_NOT_FOUND', undefined));
    render(<App route={`/customer/assistant/${id}`} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('This conversation does not exist or is not accessible to your account.');
    await act(async () => { await i18n.changeLanguage('tr'); });
    expect(screen.getByRole('alert')).toHaveTextContent('Bu konuşma mevcut değil veya hesabınız tarafından erişilemiyor.');
    expect(aiV3Api.get).toHaveBeenCalledTimes(1);
  });
});
