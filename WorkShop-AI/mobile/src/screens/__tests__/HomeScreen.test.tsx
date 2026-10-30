import { act, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import { searchApi } from '@/src/api/search';
import i18n from '@/src/i18n';
import HomeScreen from '../HomeScreen';
import type { SearchResult } from '@/src/types/search';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@expo/vector-icons/MaterialIcons', () => () => null);
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/src/context/AuthContext', () => ({ useAuth: () => ({ user: { displayName: 'Emma' } }) }));
jest.mock('@/src/screens/NotificationsScreen', () => ({ NotificationBell: () => null }));
jest.mock('@/src/api/search', () => ({ searchApi: { categories: jest.fn(), search: jest.fn() } }));

const service: SearchResult = {
  serviceId: 'cleaning-service', providerId: 'cleaning-provider', title: 'Morning cleaning', description: 'Two rooms',
  priceMinor: 14950, currency: 'TRY', categoryId: 'cleaning', categoryName: 'Cleaning', categorySlug: 'cleaning',
  businessName: 'Emma Cleaning', ratingAverage: 4.5, ratingCount: 2, verificationStatus: 'verified',
  distanceKm: null, createdAt: '2026-10-01T00:00:00Z',
};

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('en');
  (searchApi.categories as jest.Mock).mockResolvedValue({ categories: [] });
});

afterEach(async () => { await i18n.changeLanguage('en'); });

async function renderHome(result: SearchResult) {
  (searchApi.search as jest.Mock).mockResolvedValue({ results: [result], pagination: { page: 1, limit: 12, total: 1, totalPages: 1 } });
  await render(<I18nextProvider i18n={i18n}><HomeScreen /></I18nextProvider>);
}

it.each([
  { language: 'en', priceMinor: 14950, currency: 'TRY', expected: 'TRY 149.50' },
  { language: 'tr', priceMinor: 14950, currency: 'TRY', expected: '₺149,50' },
  { language: 'en', priceMinor: 149, currency: 'JPY', expected: 'JPY 149' },
])('shows $priceMinor $currency minor units correctly in $language', async ({ language, priceMinor, currency, expected }) => {
  await i18n.changeLanguage(language);
  const result = { ...service, priceMinor, currency };
  await renderHome(result);
  const text = await screen.findByText(expected.replace(/ /g, '\u00a0'));
  expect(text.props.children.replace(/\u00a0/g, ' ')).toBe(expected);
  expect(result.priceMinor).toBe(priceMinor);
  expect(result.currency).toBe(currency);
});

it('updates a loaded price when the language changes without repeating either read', async () => {
  await renderHome(service);
  await screen.findByText('TRY\u00a0149.50');
  expect(searchApi.categories).toHaveBeenCalledTimes(1);
  expect(searchApi.search).toHaveBeenCalledTimes(1);
  await act(async () => { await i18n.changeLanguage('tr'); });
  expect(screen.getByText('₺149,50')).toBeTruthy();
  expect(screen.getByText('Morning cleaning')).toBeTruthy();
  await act(async () => { await i18n.changeLanguage('en'); });
  expect(screen.getByText('TRY\u00a0149.50')).toBeTruthy();
  expect(searchApi.categories).toHaveBeenCalledTimes(1);
  expect(searchApi.search).toHaveBeenCalledTimes(1);
  expect(service.priceMinor).toBe(14950);
  expect(service.currency).toBe('TRY');
});
