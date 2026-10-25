import { ApiError } from '../../../api/client';
import i18n from '../../../i18n';
import { userMessageText } from '../../../utils/errors';
import {
  accountStatusText,
  bookingErrorMessage,
  categoryLabel,
  failureMessage,
  paymentStatusText,
  verificationText,
  weekdayName,
} from '../providerLabels';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('names weekdays from Sunday (0) to Saturday (6) in the current language', async () => {
  expect(weekdayName(0)).toBe('Sunday');
  expect(weekdayName(6)).toBe('Saturday');
  await i18n.changeLanguage('tr');
  expect(weekdayName(0)).toBe('Pazar');
  expect(weekdayName(1)).toBe('Pazartesi');
  expect(weekdayName(4)).toBe('Perşembe');
});

it('translates seeded category names and keeps other names unchanged', async () => {
  await i18n.changeLanguage('tr');
  expect(categoryLabel('Plumbing', 'plumbing')).toBe('Tesisat');
  expect(categoryLabel('Garden design', 'garden-design')).toBe('Garden design');
});

it('keeps API errors for later translation and uses a key for other failures', async () => {
  const apiError = new ApiError('Service request was not found.', 404, 'SERVICE_REQUEST_NOT_FOUND');
  const fromApi = failureMessage(apiError, 'providerWorkspace.requestDetail.loadFailed');
  const fromNetwork = failureMessage(new Error('offline'), 'providerWorkspace.requestDetail.loadFailed');

  expect(userMessageText(fromApi)).toBe('Service request was not found.');
  expect(userMessageText(fromNetwork)).toBe('Unable to load this assigned request.');
  await i18n.changeLanguage('tr');
  expect(userMessageText(fromNetwork)).toBe('Bu atanmış talep yüklenemedi.');
  expect(userMessageText(fromApi)).not.toBe('Service request was not found.');
});

it('labels account and verification statuses without changing the stored value', async () => {
  expect(accountStatusText('active')).toBe('Active');
  expect(verificationText('verified')).toBe('Verified provider');
  await i18n.changeLanguage('tr');
  expect(accountStatusText('suspended')).toBe('Askıya alındı');
  expect(accountStatusText('')).toBe('Hesap durumu bilinmiyor');
  expect(verificationText('pending')).toBe('Doğrulama beklemede');
  expect(verificationText('unverified')).toBe('Doğrulama: Doğrulanmadı');
  expect(verificationText('custom_state')).toBe('Doğrulama: custom_state');
});

it('labels provider payment statuses in both languages', async () => {
  expect(paymentStatusText('unpaid')).toBe('Unpaid');
  expect(paymentStatusText('succeeded')).toBe('Paid');
  await i18n.changeLanguage('tr');
  expect(paymentStatusText('unavailable')).toBe('Geçici olarak kullanılamıyor');
  expect(paymentStatusText('refunded')).toBe('İade edildi');
});

it('maps booking errors to fixed message keys', async () => {
  const conflict = bookingErrorMessage(new ApiError('Conflict', 409, 'BOOKING_CONFLICT'));
  expect(conflict).toEqual({ key: 'providerWorkspace.bookingDetail.errors.conflict' });
  expect(bookingErrorMessage(new ApiError('Slow down', 429, 'RATE_LIMITED'))).toEqual({ key: 'bookings.errors.tooManyRequests' });
  expect(bookingErrorMessage(new Error('offline'))).toEqual({ key: 'bookings.errors.generic' });
  await i18n.changeLanguage('tr');
  expect(userMessageText(conflict)).toBe('Bu rezervasyon artık planlanmış başka bir rezervasyonla çakışıyor.');
});
