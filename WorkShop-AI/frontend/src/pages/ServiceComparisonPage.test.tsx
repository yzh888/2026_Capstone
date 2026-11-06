import { act, cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import type { SearchResponse, SearchResult } from '../types/api';
import { cacheSearchResponse, setComparisonSelection } from '../utils/searchComparison';
import { ServiceComparisonPage } from './ServiceComparisonPage';

function result(overrides: Partial<SearchResult>): SearchResult {
  return {
    serviceId: 'service-1', title: 'Boya badana', description: 'İç cephe boyası', priceMinor: 150000, currency: 'TRY',
    categoryId: 'category-1', categoryName: 'Painting', providerId: 'provider-1', businessName: 'Usta Boya',
    ratingAverage: 4.5, ratingCount: 3, verificationStatus: 'verified', distanceKm: 2.5,
    matchedLocation: { city: 'Istanbul', district: 'Kadıköy' }, createdAt: '2026-09-01T00:00:00Z', ...overrides,
  };
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await i18n.changeLanguage('en');
});

it('formats ratings and distances for the selected language without changing stored values', async () => {
  const first = result({});
  const second = result({ serviceId: 'service-2', providerId: 'provider-2', businessName: 'Hızlı Tadilat', ratingAverage: 4, distanceKm: 12.25 });
  const contextKey = 'q=boya';
  cacheSearchResponse(contextKey, { results: [first, second] } as unknown as SearchResponse);
  setComparisonSelection(contextKey, [first.serviceId, second.serviceId]);

  render(<MemoryRouter initialEntries={[`/customer/search/compare?${contextKey}`]}><ServiceComparisonPage /></MemoryRouter>);
  expect(screen.getByText('4.5 / 5 (3)')).toBeInTheDocument();
  expect(screen.getByText('2.5 km')).toBeInTheDocument();
  expect(screen.getByText('4.0 / 5 (3)')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('4,5 / 5 (3)')).toBeInTheDocument();
  expect(screen.getByText('2,5 km')).toBeInTheDocument();
  expect(screen.getByText('4,0 / 5 (3)')).toBeInTheDocument();
  expect(first.ratingAverage).toBe(4.5);
  expect(first.distanceKm).toBe(2.5);
});

for (const count of [2, 3]) {
  for (const language of ['en', 'tr']) {
    it(`keeps ${count} action groups in their own table cells in ${language}`, async () => {
      await i18n.changeLanguage(language);
      const services = Array.from({ length: count }, (_, index) => result({serviceId: `column-${index}`, title: `A very long service name for column ${index} — complete home maintenance`, businessName: `Business ${index}`}));
      cacheSearchResponse('old-page', {results: services} as SearchResponse);
      setComparisonSelection('old-page', services.map(service => service.serviceId));
      render(<MemoryRouter initialEntries={['/customer/search/compare?page=2&sort=price_asc']}><ServiceComparisonPage /></MemoryRouter>);
      const row = screen.getByRole('rowheader', {name: i18n.t('search.comparison.actions')}).closest('tr')!;
      const cells = within(row).getAllByRole('cell');
      expect(cells).toHaveLength(count);
      cells.forEach(cell => {
        expect(cell).not.toHaveClass('comparison-actions');
        const details = within(cell).getByRole('link', {name: i18n.t('search.comparison.viewFullDetails')});
        const quote = within(cell).getByRole('link', {name: i18n.t('search.comparison.chooseService')});
        expect(details.parentElement).toBe(quote.parentElement);
        expect(details.parentElement).toHaveClass('comparison-actions');
        expect(details.parentElement?.parentElement).toBe(cell);
        expect(details).toHaveAttribute('href', '/customer/search/results?page=2&sort=price_asc');
        expect(quote).toHaveAttribute('href', '/customer/search/results?page=2&sort=price_asc');
      });
    });
  }
}
