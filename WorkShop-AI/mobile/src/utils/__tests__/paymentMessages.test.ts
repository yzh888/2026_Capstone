import { ApiError } from '../../api/client';
import i18n from '../../i18n';
import { TranslatableError, userMessageText } from '../errors';
import {
  paymentResultMessage,
  paymentStartError,
  paymentStatusLabel,
  stripeDeclineMessage,
} from '../paymentMessages';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('stripeDeclineMessage', () => {
  it('translates a known decline code', () => {
    expect(userMessageText(stripeDeclineMessage('insufficient_funds'))).toBe(
      'Your card has insufficient funds.',
    );
  });

  it('uses the general failure text for an unknown or missing code', () => {
    expect(userMessageText(stripeDeclineMessage('some_new_code'))).toBe(
      'The payment was not completed.',
    );
    expect(userMessageText(stripeDeclineMessage(null))).toBe('The payment was not completed.');
  });

  it('follows a language change after the code was stored', async () => {
    const message = stripeDeclineMessage('card_declined');
    expect(userMessageText(message)).toBe('Your card was declined.');
    await i18n.changeLanguage('tr');
    expect(userMessageText(message)).toBe('Kartınız reddedildi.');
    expect(userMessageText(stripeDeclineMessage('some_new_code'))).toBe('Ödeme tamamlanmadı.');
  });
});

describe('paymentStartError', () => {
  it('maps backend payment codes to keys', () => {
    const error = new ApiError('Booking already paid', 409, 'BOOKING_ALREADY_PAID');
    expect(paymentStartError(error)).toEqual({ key: 'payments.startErrors.BOOKING_ALREADY_PAID' });
  });

  it('keeps an unknown conflict as the original error', () => {
    const error = new ApiError('The booking changed.', 409, 'SOMETHING_ELSE');
    expect(paymentStartError(error)).toEqual({ error });
    expect(userMessageText(paymentStartError(error))).toBe('The booking changed.');
  });

  it('maps rate limits and unknown errors', async () => {
    expect(paymentStartError(new ApiError('slow down', 429, 'RATE_LIMITED'))).toEqual({
      key: 'errors.RATE_LIMITED',
    });
    expect(userMessageText(paymentStartError(new Error('socket closed')))).toBe(
      'Unable to start the payment. Check your connection and try again.',
    );
    await i18n.changeLanguage('tr');
    expect(userMessageText(paymentStartError(new Error('socket closed')))).toBe(
      'Ödeme başlatılamadı. Bağlantınızı kontrol edip tekrar deneyin.',
    );
  });

  it('shows app errors in the current language', async () => {
    const message = paymentStartError(new TranslatableError('payments.startErrors.incompleteSession'));
    await i18n.changeLanguage('tr');
    expect(userMessageText(message)).toBe('Ödeme hizmeti eksik bir ödeme oturumu döndürdü.');
  });
});

describe('paymentResultMessage', () => {
  const base = { unavailable: false, declineCode: null, sheetOutcome: undefined };

  it('uses the decline code for a failed payment', () => {
    const message = paymentResultMessage({ ...base, status: 'failed', declineCode: 'expired_card' });
    expect(userMessageText(message)).toBe('Your card has expired.');
  });

  it('describes a closed Payment Sheet while the payment is pending', async () => {
    const message = paymentResultMessage({ ...base, status: 'pending', sheetOutcome: 'cancelled' });
    expect(message).toEqual({ key: 'payments.resultScreen.sheetCancelled' });
    await i18n.changeLanguage('tr');
    expect(userMessageText(message)).toBe(
      'Ödeme ekranı kapatıldı. Sunucu kesin bir ödeme sonucunu henüz doğrulamadı.',
    );
  });

  it('reports an unavailable result and a not-final result', () => {
    expect(paymentResultMessage({ ...base, status: undefined, unavailable: true })).toEqual({
      key: 'payments.resultScreen.unavailable',
    });
    expect(paymentResultMessage({ ...base, status: 'authorized' })).toEqual({
      key: 'payments.resultScreen.notFinal',
    });
  });
});

describe('paymentStatusLabel', () => {
  it('translates statuses and falls back to the raw value', async () => {
    expect(paymentStatusLabel('succeeded')).toBe('Paid');
    await i18n.changeLanguage('tr');
    expect(paymentStatusLabel('succeeded')).toBe('Ödendi');
    expect(paymentStatusLabel('on_hold' as never)).toBe('on_hold');
  });
});
