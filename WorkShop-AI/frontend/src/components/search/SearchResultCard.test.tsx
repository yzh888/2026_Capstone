import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { SearchResult } from '../../types/api';
import { SearchResultCard } from './SearchResultCard';

const result = {
  serviceId: 'service-1',
  providerId: 'provider-1',
  businessName: 'Harbour Plumbing',
  title: 'Leak Repair',
  description: 'Fix leaking pipes',
  categoryName: 'Plumbing',
  categorySlug: 'plumbing',
  priceMinor: 12000,
  currency: 'AUD',
  ratingAverage: 4.5,
  ratingCount: 12,
  verificationStatus: 'verified',
  distanceKm: 2.25,
  rank: 1,
  rankingReasons: [
    'High semantic relevance',
    'Within service area (2.5 km away)',
    'Partially available during the requested time (50% overlap)',
    'A brand new reason',
  ],
  rankingReasonCodes: [
    { code: 'highSemanticRelevance', params: {} },
    { code: 'withinServiceArea', params: { distanceKm: 2.5 } },
    { code: 'partiallyAvailable', params: { overlapPercent: 50 } },
    { code: null, params: {} },
  ],
} as unknown as SearchResult;

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

it('shows ranking reasons in English and Turkish, keeping unknown reasons as sent', async () => {
  render(<SearchResultCard result={result} onViewDetails={() => undefined} />);
  expect(screen.getByText('High semantic relevance')).toBeInTheDocument();
  expect(screen.getByText('Within service area (2.5 km away)')).toBeInTheDocument();
  expect(screen.getByText('Partially available during the requested time (50% overlap)')).toBeInTheDocument();
  expect(screen.getByText('4.5 (12)', { exact: false })).toBeInTheDocument();
  expect(screen.getByText('2.3 km away')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByText('Yüksek anlamsal uygunluk')).toBeInTheDocument();
  expect(screen.getByText('Hizmet alanı içinde (2,5 km uzaklıkta)')).toBeInTheDocument();
  expect(screen.getByText('İstenen zaman aralığında kısmen müsait (%50 örtüşme)')).toBeInTheDocument();
  expect(screen.getByText('A brand new reason')).toBeInTheDocument();
  expect(screen.getByText('4,5 (12)', { exact: false })).toBeInTheDocument();
  expect(screen.getByText('2,3 km uzaklıkta')).toBeInTheDocument();
});

it('shows server reasons when the response has no codes', () => {
  render(<SearchResultCard result={{ ...result, rankingReasonCodes: undefined }} onViewDetails={() => undefined} />);
  expect(screen.getByText('Within service area (2.5 km away)')).toBeInTheDocument();
});

it('disables adding at the limit while allowing selected services to be removed', () => {
 const toggle = () => {};
 const view = render(<SearchResultCard result={result} onViewDetails={() => {}} onToggleCompare={toggle} compareDisabled />);
 expect(screen.getByRole('button', {name: 'Add to comparison'})).toBeDisabled();
 view.rerender(<SearchResultCard result={result} onViewDetails={() => {}} onToggleCompare={toggle} compareDisabled compared />);
 expect(screen.getByRole('button', {name: 'Remove from comparison'})).toBeEnabled();
});
