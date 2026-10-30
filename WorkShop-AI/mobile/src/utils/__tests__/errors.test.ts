import { ApiError } from '../../api/client';
import i18n from '../../i18n';
import { userMessageText, type UserMessage } from '../errors';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

afterEach(async () => { await i18n.changeLanguage('en'); });

it.each([
  ['PAYMENT_IN_PROGRESS', 'A payment for this booking is already being processed.', 'Bu rezervasyon için bir ödeme zaten işleniyor.'],
  ['QUOTE_TIME_MISMATCH', 'Booking time must match the accepted quote.', 'Rezervasyon zamanı kabul edilen teklifle aynı olmalıdır.'],
])('switches a saved %s conflict between English and Turkish', async (code, english, turkish) => {
  await i18n.changeLanguage('en');
  const error = new ApiError(english, 409, code);
  const message: UserMessage = { error };
  expect(userMessageText(message)).toBe(english);
  await i18n.changeLanguage('tr');
  expect(userMessageText(message)).toBe(turkish);
  await i18n.changeLanguage('en');
  expect(userMessageText(message)).toBe(english);
  expect(error.code).toBe(code);
  expect(error.message).toBe(english);
});
