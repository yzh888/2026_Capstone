import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { cacheSearchResponse, clearComparisonSession, selectedComparisonServices, setComparisonSelection } from '../utils/searchComparison';
import { ServiceComparisonPage } from './ServiceComparisonPage';
import type { SearchResult } from '../types/api';
import { recommendationApi } from '../api/recommendations';
import { SearchResultsPage } from './SearchResultsPage';

vi.mock('../api/categories', () => ({ categoriesApi: { list: vi.fn().mockResolvedValue({ categories: [] }) } }));
vi.mock('../api/locations', () => ({ locationsApi: { list: vi.fn().mockResolvedValue({ locations: [] }) } }));
vi.mock('../api/search', () => ({ searchApi: { search: vi.fn().mockResolvedValue({ results: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } }) } }));
vi.mock('../components/search/ServiceDetailModal', () => ({ ServiceDetailModal: ({ service, initialStep }: { service: SearchResult; initialStep: string }) => <div data-testid="detail">{service.serviceId}:{initialStep}</div> }));
vi.mock('../api/recommendations', () => ({ recommendationApi: { guide: vi.fn(), preview: vi.fn(), recommend: vi.fn() } }));

const guide = vi.mocked(recommendationApi.guide);
const preview = vi.mocked(recommendationApi.preview);

beforeEach(() => {
  clearComparisonSession();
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

const comparisonServices = Array.from({ length: 4 }, (_, i) => ({
 serviceId: `service-${i}`, providerId: `provider-${i}`, title: `Service ${i}`, businessName: `Business ${i}`,
 description: '', categoryName: 'Cleaning', priceMinor: 100, currency: 'AUD', ratingCount: 0, ratingAverage: 0,
 verificationStatus: 'verified', distanceKm: null, createdAt: '', categoryId: 'c',
} as SearchResult));
function seedSelection() {
 cacheSearchResponse('old-page', { results: comparisonServices, pagination: {page: 1, limit: 10, total: 4, totalPages: 1} });
 setComparisonSelection('old-page', comparisonServices.slice(0,3).map(service => service.serviceId));
}
it('shows off-page previews, enables start at two, and synchronizes remove and clear', async () => {
 seedSelection();
 render(<MemoryRouter initialEntries={['/customer/search/results']}><SearchResultsPage /></MemoryRouter>);
 expect(screen.getByRole('button', {name: 'Start comparison'})).toBeEnabled();
 fireEvent.click(screen.getByRole('button', {name: 'Remove Service 0 — Business 0 from comparison'}));
 expect(screen.getByText('Selected 2/3')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button', {name: 'Remove Service 1 — Business 1 from comparison'}));
 expect(screen.getByRole('button', {name: 'Start comparison'})).toBeDisabled();
 expect(screen.getByText('Select at least 2 services to start comparison.')).toBeInTheDocument();
 fireEvent.click(within(screen.getByRole('region', {name: 'Compare services'})).getByRole('button', {name: 'Clear'}));
 expect(selectedComparisonServices()).toEqual([]);
 expect(screen.getByText('Selected 0/3')).toBeInTheDocument();
 await waitFor(() => expect(screen.queryByText('Searching for services…')).not.toBeInTheDocument());
});
for (const step of ['detail', 'booking']) {
 for (const index of [0, 1, 2]) {
 it(`opens off-page comparison ${step} for column ${index + 1} using stored service data`, async () => {
  seedSelection();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  render(<MemoryRouter initialEntries={['/customer/search/compare?page=2']}><Routes><Route path="/customer/search/compare" element={<ServiceComparisonPage />} /><Route path="/customer/search/results" element={<SearchResultsPage />} /></Routes></MemoryRouter>);
  const links = screen.getAllByRole('link');
  const target = links.filter(link => link.textContent === i18n.t(step === 'detail' ? 'search.comparison.viewFullDetails' : 'search.comparison.chooseService'))[index];
  expect(target).toBeTruthy();
  fireEvent.click(target!);
  expect(await screen.findByTestId('detail')).toHaveTextContent(`service-${index}:${step}`);
  vi.restoreAllMocks();
 });
 }
}

it('renders separate service and business labels with full-name tooltips and accessible removal', async () => {
 seedSelection();
 render(<MemoryRouter initialEntries={['/customer/search/results']}><SearchResultsPage /></MemoryRouter>);
 const panel = screen.getByRole('region', {name: 'Compare services'});
 expect(within(panel).getAllByRole('article')).toHaveLength(3);
 expect(within(panel).getByText('Service 0')).toHaveAttribute('title', 'Service 0');
 expect(within(panel).getByText('Business 0')).toHaveAttribute('title', 'Business 0');
 expect(within(panel).getByRole('button', {name: 'Remove Service 0 — Business 0 from comparison'})).toBeEnabled();
 await act(() => i18n.changeLanguage('tr'));
 expect(within(panel).getByText('Seçilen 3/3')).toBeInTheDocument();
 expect(within(panel).getByRole('button', {name: 'Karşılaştırmayı başlat'})).toBeEnabled();
 expect(within(panel).getByRole('button', {name: 'Temizle'})).toBeEnabled();
});
