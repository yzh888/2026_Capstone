import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { recommendationApi } from '../api/recommendations';
import { regionCurrency } from '../utils/currencies';
import { SearchResultsPage, searchQueryFromParams } from './SearchResultsPage';

vi.mock('../api/categories', () => ({ categoriesApi: { list: vi.fn().mockResolvedValue({ categories: [] }) } }));
vi.mock('../api/locations', () => ({ locationsApi: { list: vi.fn().mockResolvedValue({ locations: [] }) } }));
vi.mock('../api/search', () => ({ searchApi: { search: vi.fn().mockResolvedValue({ results: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } }) } }));
vi.mock('../components/search/ServiceDetailModal', () => ({ ServiceDetailModal: () => null }));
vi.mock('../api/recommendations', () => ({ recommendationApi: { guide: vi.fn(), preview: vi.fn(), recommend: vi.fn() } }));

const guide = vi.mocked(recommendationApi.guide);
const preview = vi.mocked(recommendationApi.preview);

beforeEach(() => {
  sessionStorage.clear();
  guide.mockReset();
  preview.mockReset();
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

function renderAt(query: string) {
  return render(<MemoryRouter initialEntries={[`/search?q=${encodeURIComponent(query)}`]}><SearchResultsPage /></MemoryRouter>);
}

it('reads a supported currency from the URL and otherwise uses the region currency', () => {
  expect(searchQueryFromParams(new URLSearchParams('minPrice=100&currency=aud')).currency).toBe('AUD');
  expect(searchQueryFromParams(new URLSearchParams('currency=XYZ')).currency).toBe(regionCurrency());
  expect(searchQueryFromParams(new URLSearchParams('')).currency).toBe(regionCurrency());
});

it('shows coded guidance in English and Turkish without searching again', async () => {
  guide.mockResolvedValue({
    intent: 'greeting',
    messageCode: 'greeting',
    message: 'Hi! Tell me what you need help with, and I can help you find a local service.',
    suggestedQueries: [
      { code: 'plumbing', label: 'Water leak or plumbing', query: 'Water is leaking under my kitchen sink.' },
      { code: 'futureCode', label: 'Garden help', query: 'My lawn needs mowing.' },
    ],
  });
  renderAt('hi');

  expect(await screen.findByRole('heading', { name: 'Hi! Tell me what you need help with, and I can help you find a local service.' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Water leak or plumbing' })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Garden help' })).toBeInTheDocument());
  const calls = guide.mock.calls.length;

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByRole('heading', { name: 'Merhaba! Neye ihtiyacınız olduğunu söyleyin, size yerel bir hizmet bulmanızda yardımcı olayım.' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Su kaçağı veya tesisat' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Garden help' })).toBeInTheDocument();
  expect(guide).toHaveBeenCalledTimes(calls);
});

it('falls back to the server text when the code is missing or unknown', async () => {
  guide.mockResolvedValue({ intent: 'needs_detail', message: 'Server says hello.', suggestedQueries: [] });
  await i18n.changeLanguage('tr');
  renderAt('hmm');
  expect(await screen.findByRole('heading', { name: 'Server says hello.' })).toBeInTheDocument();
});

it('shows the semantic preview message in Turkish', async () => {
  guide.mockResolvedValue({ intent: 'service_request', messageCode: null, message: null, suggestedQueries: [] });
  preview.mockResolvedValue({
    recommendationMethod: 'semantic_preview',
    needsClarification: true,
    messageCode: 'needsDetail',
    message: 'Please add a little more detail about the service you need.',
    results: [],
    pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
  });
  renderAt('lights flicker');
  expect(await screen.findByText('Please add a little more detail about the service you need.')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Lütfen ihtiyacınız olan hizmet hakkında biraz daha ayrıntı ekleyin.')).toBeInTheDocument();
});
