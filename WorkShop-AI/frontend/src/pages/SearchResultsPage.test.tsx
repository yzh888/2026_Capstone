import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { cacheSearchResponse, clearComparisonSession, selectedComparisonServices, setComparisonSelection } from '../utils/searchComparison';
import { ServiceComparisonPage } from './ServiceComparisonPage';
import type { SearchResult } from '../types/api';
import { recommendationApi } from '../api/recommendations';
import { searchApi } from '../api/search';
import { regionCurrency } from '../utils/currencies';
import { SearchResultsPage, searchQueryFromParams } from './SearchResultsPage';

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
  vi.mocked(recommendationApi.recommend).mockReset();
  vi.mocked(searchApi.search).mockClear();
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

it.each(['hi', 'Water is leaking under my kitchen sink.'])('uses only ordinary search for %s, including after a language switch', async query => {
 renderAt(query);
 await waitFor(() => expect(searchApi.search).toHaveBeenCalledWith(expect.objectContaining({q: query, currency: regionCurrency()}), expect.any(AbortSignal)));
 await waitFor(() => expect(screen.queryByText('Searching for services…')).not.toBeInTheDocument());
 const calls = vi.mocked(searchApi.search).mock.calls.length;
 await act(() => i18n.changeLanguage('tr'));
 expect(searchApi.search).toHaveBeenCalledTimes(calls);
 expect(guide).not.toHaveBeenCalled();
 expect(preview).not.toHaveBeenCalled();
 expect(recommendationApi.recommend).not.toHaveBeenCalled();
});
