import { act, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import { SearchResultCard } from '@/src/components/search/SearchResultCard';
import i18n from '@/src/i18n';
import type { SearchResult } from '@/src/types/search';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock('@expo/vector-icons/MaterialIcons', () => () => null);

const result: SearchResult = {
  serviceId: 'service-1',
  title: 'Leak repair',
  description: 'Fixes kitchen leaks.',
  priceMinor: 12550,
  currency: 'TRY',
  categoryId: 'category-1',
  categoryName: 'Plumbing',
  categorySlug: 'plumbing',
  providerId: 'provider-1',
  businessName: 'Usta Su',
  ratingAverage: 4.5,
  ratingCount: 12,
  verificationStatus: 'verified',
  distanceKm: 2.5,
  createdAt: '2026-01-01T00:00:00.000Z',
  rank: 1,
  rankingReasons: ['Within service area (2.5 km away)', 'Custom server reason'],
  rankingReasonCodes: [{ code: 'withinServiceArea', params: { distanceKm: 2.5 } }, { code: null, params: {} }],
};

async function renderCard() {
  await render(
    <I18nextProvider i18n={i18n}>
      <SearchResultCard onPress={jest.fn()} onToggleCompare={jest.fn()} result={result} source="ai" />
    </I18nextProvider>,
  );
}

afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

it('shows server reasons in English as sent', async () => {
  await renderCard();
  expect(screen.getByText('Why AI recommends this service')).toBeTruthy();
  expect(screen.getByText(/Within service area \(2\.5 km away\)/)).toBeTruthy();
  expect(screen.getByText('AI recommendation #1')).toBeTruthy();
});

it('switches the visible card text to Turkish while keeping user data', async () => {
  await renderCard();
  await act(async () => {
    await i18n.changeLanguage('tr');
  });
  expect(screen.getByText('TESİSAT')).toBeTruthy();
  expect(screen.getByText('Leak repair')).toBeTruthy();
  expect(screen.getByText('Usta Su')).toBeTruthy();
  expect(screen.getByText('Doğrulanmış')).toBeTruthy();
  expect(screen.getByText('2,5 km uzaklıkta')).toBeTruthy();
  expect(screen.getByText(/Hizmet alanı içinde \(2,5 km uzaklıkta\)/)).toBeTruthy();
  expect(screen.getByText(/Custom server reason/)).toBeTruthy();
  expect(screen.getByText('Karşılaştırmaya ekle')).toBeTruthy();
});

it('disables unselected additions at the limit and leaves removal enabled', async () => {
 const view = await render(<I18nextProvider i18n={i18n}><SearchResultCard result={result} source="ai" onPress={jest.fn()} onToggleCompare={jest.fn()} compareDisabled /></I18nextProvider>);
 expect(screen.getByLabelText(i18n.t('search.mobile.card.addToComparison', {title: result.title}))).toBeDisabled();
 await view.rerender(<I18nextProvider i18n={i18n}><SearchResultCard result={result} source="ai" onPress={jest.fn()} onToggleCompare={jest.fn()} compareDisabled compared /></I18nextProvider>);
 expect(screen.getByLabelText(i18n.t('search.mobile.card.removeFromComparison', {title: result.title}))).toBeEnabled();
});
