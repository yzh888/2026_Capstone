import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistantPage } from '../../pages/AssistantPage';
import { AiV3RecommendationCard } from './AiV3RecommendationCard';
import { aiV3Api } from '../../api/aiV3';
import { parsePublicResponse } from '../../api/aiV3Protocol';
import { conversation, id, origin, page, result } from '../../test/aiFixtures';
import i18n from '../../i18n';
import type { AiRecommendation, CaveatCode, GroundedResponse, PublicResponse } from '../../types/aiV3';

const auth = vi.hoisted(() => ({ user: { id: 'account-a' } as { id: string } | null }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../api/aiV3', () => ({ aiV3Api: { pricingCapabilities: vi.fn().mockResolvedValue(null), create: vi.fn(), get: vi.fn(), submit: vi.fn(), remove: vi.fn() } }));
vi.mock('../../api/locations', () => ({ locationsApi: { list: vi.fn() } }));
vi.mock('../search/LocationAutocomplete', () => ({ LocationAutocomplete: () => <span>Optional service location</span> }));

const evidence = '33333333-3333-4333-8333-333333333333';
const clarification: PublicResponse = { status: 'clarification', message: 'Please answer the task question to continue.', next_action: 'answer_clarification', task_revision: 1, metadata: { prompt_version: null, schema_version: 'ai-v3-phase3-decision-v1' }, clarification: { question: 'How urgent is the work?', missing_fields: ['urgency'], options: ['Low', 'Normal', 'High'] } };
const serverRationale = 'The listing title is "Sink repair"; The reference listing price in minor units is 150000 TRY; request a quote. This may fit your stated need: lavabo sızdırıyor';
const recommendation: AiRecommendation = {
  provider_id: id, service_id: id, rank: 1, business_name: 'Usta Ltd', experience_years: 3, verification_status: 'verified',
  rating: { average: null, count: 0, label: 'No ratings yet' },
  service: { title: 'Sink repair', category: { id, name: 'Plumbing', slug: 'plumbing' }, reference_price: { minor: '150000', currency: 'TRY', semantics: 'reference' } },
  coverage: { city: 'Istanbul', district: null, country_code: 'TR', distance_km: 2, radius_km: 10, coverage: true, distance_basis: 'service_area_centre', location_precision: 'user_point' },
  availability: null,
  rationales: [{ need_id: 'basic_service', relation: 'possible_fit', evidence_ids: [evidence], text: serverRationale,
    facts: [{ path: '/service/title', value: '"Sink repair"' }, { path: '/service/price_minor', value: '150000' }], need_description: 'lavabo sızdırıyor' }],
  caveats: [{ code: 'no_reviews', message: 'No ratings yet; review text or sentiment was not inspected.' }],
  evidence_ids: [evidence], observed_at: conversation.created_at, expires_at: conversation.created_at,
};
const grounded: PublicResponse = { status: 'recommendations', clarification: null, recommendations: [recommendation], message: 'Grounded provider options for your task. Reference prices require a quote.', task_revision: 1, next_action: 'contact_provider', coverage: { basis: 'eligible_database_subset', search_complete: false }, caveats: [{ code: 'incomplete_candidate_set', message: 'These options use a bounded eligible database subset, not all possible providers.' }], metadata: { schema_version: 'ai-v3-phase4-decision-v1', prompt_version: null } };
const saved = (response: PublicResponse) => page([origin, { ...origin, id, role: 'assistant', sequence_no: '2', turn_id: origin.id, response }]);

function App({ route = '/customer/assistant' }: { route?: string }) {
  return <MemoryRouter initialEntries={[route]}><Routes><Route path="/customer/assistant/:conversationId?" element={<AssistantPage />} /></Routes></MemoryRouter>;
}
function expectNoRequestsRepeated() {
  expect(aiV3Api.create).not.toHaveBeenCalled(); expect(aiV3Api.submit).not.toHaveBeenCalled(); expect(aiV3Api.get).toHaveBeenCalledTimes(1);
}

beforeEach(() => {
  vi.resetAllMocks(); vi.mocked(aiV3Api.pricingCapabilities).mockResolvedValue(null); localStorage.clear(); auth.user = { id: 'account-a' };
  vi.mocked(aiV3Api.create).mockResolvedValue(conversation);
  vi.mocked(aiV3Api.submit).mockResolvedValue({ ...result, response: clarification });
  vi.mocked(aiV3Api.get).mockResolvedValue(saved(clarification));
});
afterEach(async () => { cleanup(); await i18n.changeLanguage('en'); });

describe('AI V3 server texts', () => {
  it('shows the clarification reply, question and options in English', async () => {
    render(<App route={`/customer/assistant/${id}`} />);
    expect(await screen.findByText('How urgent is the work?')).toBeInTheDocument();
    // The fixed preface only repeats "answer the question", so the question itself is shown instead.
    expect(screen.queryByText('Please answer the task question to continue.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'High' })).toBeInTheDocument();
  });

  it('shows the clarification in Turkish and a Turkish option still submits the original value', async () => {
    await i18n.changeLanguage('tr');
    const user = userEvent.setup(); render(<App />);
    await user.type(screen.getByLabelText('Hizmet talebiniz veya yanıtınız'), 'Lavabo sızdırıyor');
    await user.click(screen.getByRole('button', { name: 'Hizmet bul' }));
    expect(await screen.findByText('İş ne kadar acil?')).toBeInTheDocument();
    expect(screen.queryByText('Devam etmek için lütfen iş ile ilgili soruyu yanıtlayın.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'High' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Yüksek' }));
    expect(screen.getByLabelText('Hizmet talebiniz veya yanıtınız')).toHaveValue('High');
    await user.click(screen.getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(aiV3Api.submit).toHaveBeenCalledTimes(2));
    expect(vi.mocked(aiV3Api.submit).mock.calls[1][1].text).toBe('High');
  });

  it('shows concise match guidance while retaining the rationale and material caveats in English', async () => {
    vi.mocked(aiV3Api.get).mockResolvedValue(saved(grounded));
    render(<App route={`/customer/assistant/${id}`} />);
    expect(await screen.findByText(serverRationale)).toBeInTheDocument();
    const about = screen.getByRole('button', { name: 'About these matches' });
    expect(about).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(about);
    expect(about).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Reference only; request a provider quote.')).toBeInTheDocument();
    expect(screen.getByText('AI matches use listing data; service quality is not guaranteed.')).toBeInTheDocument();
    expect(screen.queryByText(grounded.message)).not.toBeInTheDocument();
    // Card-level caveats sit under the match explanation's evidence disclosure.
    fireEvent.click(screen.getByRole('button', { name: 'Why this match?' }));
    fireEvent.click(screen.getByText('Evidence and limitations'));
    expect(screen.getByText('No ratings yet; review text or sentiment was not inspected.')).toBeInTheDocument();
    expect(screen.getByText('These options use a bounded eligible database subset, not all possible providers.')).toBeInTheDocument();
  });

  it('switches recommendation texts to Turkish without resending, regenerating or refetching', async () => {
    vi.mocked(aiV3Api.get).mockResolvedValue(saved(grounded));
    render(<App route={`/customer/assistant/${id}`} />);
    await screen.findByText(serverRationale);
    fireEvent.click(screen.getByText('About these matches'));
    fireEvent.click(screen.getByRole('button', { name: 'Why this match?' }));
    fireEvent.click(screen.getByText('Evidence and limitations'));
    await act(async () => { await i18n.changeLanguage('tr'); });
    expect(screen.getAllByText('İlan başlığı: "Sink repair"; Alt birim cinsinden referans ilan fiyatı 150000 TRY; teklif isteyin. Bu, belirttiğiniz ihtiyaca uygun olabilir: lavabo sızdırıyor')).toHaveLength(1);
    expect(screen.getByText('Yalnızca referans tutardır; sağlayıcıdan teklif isteyin.')).toBeInTheDocument();
    expect(screen.getByText('Yapay zekâ eşleşmeleri ilan bilgilerine dayanır; hizmet kalitesi garanti edilmez.')).toBeInTheDocument();
    expect(screen.getByText('Henüz puan yok; yorum metinleri veya genel izlenim incelenmedi.')).toBeInTheDocument();
    expect(screen.getByText('Bu seçenekler tüm olası sağlayıcıları değil, uygun kayıtların sınırlı bir alt kümesini kapsar.')).toBeInTheDocument();
    expect(screen.getByText('Usta Ltd')).toBeInTheDocument();
    expectNoRequestsRepeated();
  });

  it('switches a saved clarification to Turkish without resending', async () => {
    render(<App route={`/customer/assistant/${id}`} />);
    await screen.findByText('How urgent is the work?');
    await act(async () => { await i18n.changeLanguage('tr'); });
    expect(screen.getByText('İş ne kadar acil?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Düşük' })).toBeInTheDocument();
    expectNoRequestsRepeated();
  });
});

describe('AI V3 server text fallbacks', () => {
  function card(value: AiRecommendation) {
    render(<MemoryRouter><AiV3RecommendationCard recommendation={value} onDetails={() => undefined} /></MemoryRouter>);
    return screen.getByRole('article');
  }

  it('keeps the server rationale for older responses and unknown fact paths', async () => {
    await i18n.changeLanguage('tr');
    const legacy = { ...recommendation.rationales[0], facts: undefined, need_description: undefined };
    const unknown = { ...recommendation.rationales[0], facts: [{ path: '/provider/new_fact', value: '1' }] };
    const view = card({ ...recommendation, rationales: [legacy, unknown] });
    // The lead reason appears once; the other saved reason remains in the evidence disclosure.
    fireEvent.click(within(view).getByRole('button', { name: 'Bu eşleşme neden?' }));
    fireEvent.click(within(view).getByText('Kanıt ve sınırlamalar'));
    expect(within(view).getAllByText(serverRationale)).toHaveLength(2);
  });

  it('keeps the server message for an unknown caveat code', async () => {
    await i18n.changeLanguage('tr');
    const view = card({ ...recommendation, caveats: [{ code: 'new_code' as CaveatCode, message: 'Server caveat text.' }] });
    fireEvent.click(within(view).getByRole('button', { name: 'Bu eşleşme neden?' }));
    fireEvent.click(within(view).getByText('Kanıt ve sınırlamalar'));
    expect(within(view).getByText('Server caveat text.')).toBeInTheDocument();
  });

  it('translates enum fact values in Turkish and keeps the server wording in English', async () => {
    const reason = { ...recommendation.rationales[0], relation: 'supports_need' as const, text: 'Recorded verification status is "verified". This is recorded evidence relevant to your need: lavabo sızdırıyor', facts: [{ path: '/provider/verification_status', value: '"verified"' }] };
    card({ ...recommendation, rationales: [reason] });
    expect(screen.getByText(reason.text)).toBeInTheDocument();
    await act(async () => { await i18n.changeLanguage('tr'); });
    expect(screen.getByText('Kayıtlı doğrulama durumu: doğrulanmış. Bu, ihtiyacınızla ilgili kayıtlı bir kanıttır: lavabo sızdırıyor')).toBeInTheDocument();
  });

  it('writes decimal numbers in the reason text with the Turkish decimal comma', async () => {
    const reason = { ...recommendation.rationales[0], text: 'Aggregate listing rating is 4.5; Distance to the service-area centre in km is 12.25. This may fit your stated need: lavabo sızdırıyor',
      facts: [{ path: '/provider/rating_average', value: '4.5' }, { path: '/coverage/distance_km', value: '12.25' }] };
    card({ ...recommendation, rating: { ...recommendation.rating, count: 3 }, rationales: [reason] });
    expect(screen.getByText(reason.text)).toBeInTheDocument();
    await act(async () => { await i18n.changeLanguage('tr'); });
    const turkish = screen.getByText(/4,5/);
    expect(turkish).toHaveTextContent('12,25');
    expect(turkish).not.toHaveTextContent('4.5');
  });
});

describe('AI V3 rationale parameters on the protocol boundary', () => {
  it('accepts responses with and without template parameters and leaves them unchanged', () => {
    expect(parsePublicResponse(grounded)).toEqual(grounded);
    const legacy = structuredClone(grounded) as GroundedResponse;
    delete legacy.recommendations[0].rationales[0].facts; delete legacy.recommendations[0].rationales[0].need_description;
    expect(parsePublicResponse(legacy)).toEqual(legacy);
  });

  it('rejects unexpected fields and empty template parameters', () => {
    const extra = structuredClone(grounded) as GroundedResponse;
    (extra.recommendations[0].rationales[0] as unknown as Record<string, unknown>).template = 'x';
    expect(() => parsePublicResponse(extra)).toThrow();
    const empty = structuredClone(grounded) as GroundedResponse;
    empty.recommendations[0].rationales[0].facts = [];
    expect(() => parsePublicResponse(empty)).toThrow();
    const badFact = structuredClone(grounded) as GroundedResponse;
    badFact.recommendations[0].rationales[0].facts = [{ path: '/service/title', value: '"x"', note: 'y' } as never];
    expect(() => parsePublicResponse(badFact)).toThrow();
  });
});
