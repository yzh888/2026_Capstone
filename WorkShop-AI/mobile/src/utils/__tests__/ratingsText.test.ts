import i18n from '@/src/i18n';
import { dimensions, statusLabel } from '@/src/types/ratings';
import { formatAverage, formatCount, ratingDimensionLabel, ratingStatusLabel } from '@/src/utils/ratingsText';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('labels every rating dimension in both languages', async () => {
  expect(dimensions.map(([, , key]) => ratingDimensionLabel(key))).toEqual([
    'Overall Rating', 'Quality', 'Communication', 'Price', 'Punctuality',
  ]);
  await i18n.changeLanguage('tr');
  expect(dimensions.map(([, , key]) => ratingDimensionLabel(key))).toEqual([
    'Genel puan', 'Kalite', 'İletişim', 'Fiyat', 'Dakiklik',
  ]);
});

it('translates statuses and shows unknown ones as unavailable', async () => {
  expect(ratingStatusLabel('provisional')).toBe('Provisional');
  expect(ratingStatusLabel('new-status')).toBe('Unavailable');
  await i18n.changeLanguage('tr');
  expect(ratingStatusLabel('verified')).toBe('Doğrulandı');
  expect(ratingStatusLabel('insufficient_data')).toBe('Yetersiz veri');
  expect(ratingStatusLabel('new-status')).toBe('Kullanılamıyor');
  expect(ratingStatusLabel(null)).toBe('Kullanılamıyor');
});

it('keeps the shared English statusLabel unchanged for the Web tests', async () => {
  await i18n.changeLanguage('tr');
  expect(statusLabel('verified')).toBe('Verified');
});

it('formats averages and counts in the current language', async () => {
  expect(formatAverage(4.333)).toBe('4.33');
  expect(formatAverage(null)).toBe('—');
  await i18n.changeLanguage('tr');
  expect(formatAverage(4.333)).toBe('4,33');
  expect(formatCount(1234)).toBe('1.234');
  expect(i18n.t('ratings.summary.reviewCount', { count: 3 })).toBe('3 değerlendirme');
});
