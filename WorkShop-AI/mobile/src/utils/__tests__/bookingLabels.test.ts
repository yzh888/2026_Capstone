import { ApiError } from '../../api/client';
import i18n from '../../i18n';
import {
  bookingStatusLabel,
  customerBookingError,
  formatBookingDateTime,
  formatBookingLocation,
  formatBookingMoney,
} from '../bookingLabels';
import { userMessageText } from '../errors';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('translates booking statuses and falls back to the raw value', async () => {
  expect(bookingStatusLabel('pending')).toBe('Awaiting provider confirmation');
  await i18n.changeLanguage('tr');
  expect(bookingStatusLabel('cancelled')).toBe('İptal edildi');
  expect(bookingStatusLabel('archived' as never)).toBe('archived');
});

it('formats money in the current language without changing the amount', async () => {
  const english = formatBookingMoney(123450, 'TRY');
  await i18n.changeLanguage('tr');
  const turkish = formatBookingMoney(123450, 'TRY');
  expect(english).toContain('1,234.50');
  expect(turkish).toContain('1.234,50');
});

it('uses a translated fallback for an invalid date and missing location', async () => {
  expect(formatBookingDateTime('not a date')).toBe('Unavailable');
  expect(formatBookingLocation(null)).toBe('Location unavailable');
  await i18n.changeLanguage('tr');
  expect(formatBookingDateTime('not a date')).toBe('Mevcut değil');
  expect(formatBookingLocation(null)).toBe('Konum bilgisi yok');
});

it('maps booking errors to messages that follow the language', async () => {
  const message = customerBookingError(new ApiError('Not found', 404, 'BOOKING_NOT_FOUND'));
  expect(userMessageText(message)).toBe('This booking could not be found.');
  await i18n.changeLanguage('tr');
  expect(userMessageText(message)).toBe('Bu rezervasyon bulunamadı.');
  expect(userMessageText(customerBookingError(new Error('offline')))).toBe(
    'Bu istek tamamlanamadı. Bağlantınızı kontrol edip tekrar deneyin.',
  );
});
