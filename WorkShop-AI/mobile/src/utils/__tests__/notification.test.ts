import type { Notification } from '../../api/support';
import i18n from '../../i18n';
import { formatMoney } from '../format';
import { formatNotificationTime, notificationBody, notificationTitle } from '../notification';

const STARTS_AT = '2026-10-21T09:30:00.000Z';

function notification(type: string, metadata: Notification['metadata'] = null, body = 'Stored English body.', title = 'Stored title'): Notification {
  return { id: 'n1', type, title, body, metadata, readAt: null, createdAt: STARTS_AT };
}

function withParams(type: string, params: Record<string, unknown>) {
  return notification(type, { bookingId: 'b1', params });
}

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('notificationTitle', () => {
  it('translates known types and keeps the stored title for unknown types', async () => {
    expect(notificationTitle(notification('quote_received'))).toBe('New quote received');
    await i18n.changeLanguage('tr');
    expect(notificationTitle(notification('quote_received'))).toBe('Yeni teklif alındı');
    expect(notificationTitle(notification('loyalty_bonus', null, '', 'Bonus earned'))).toBe('Bonus earned');
  });
});

describe('notificationBody with stored parameters', () => {
  it.each([
    ['quote_accepted', { customerName: 'Can' }, 'Can accepted your quote.', 'Can teklifinizi kabul etti.'],
    ['message_received', { senderName: 'Deniz' }, 'Deniz sent you a new marketplace message.', 'Deniz size yeni bir pazar yeri mesajı gönderdi.'],
  ])('renders %s in English and Turkish', async (type, params, english, turkish) => {
    const item = withParams(type, params);
    expect(notificationBody(item)).toBe(english);
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe(turkish);
  });

  it('formats amounts from the exact minor units in the current language', async () => {
    const item = withParams('quote_received', { providerName: 'Ayşe Usta', amountMinor: 250000, currency: 'TRY' });
    expect(notificationBody(item)).toBe(`Ayşe Usta sent you a quote of ${formatMoney(250000, 'TRY')}.`);
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe('Ayşe Usta size ₺2.500,00 tutarında bir teklif gönderdi.');
  });

  it('shows booking times in UTC with the zone named', async () => {
    // Some ICU versions add "am" to the English 2-digit hour; the time itself must stay 09:30 UTC.
    expect(formatNotificationTime(STARTS_AT)).toMatch(/^21 Oct 2026, 09:30( am)? UTC$/);
    expect(notificationBody(withParams('booking_reminder', { startsAt: STARTS_AT })))
      .toBe(`Reminder: your booking starts at ${formatNotificationTime(STARTS_AT)} (within 24 hours).`);
    await i18n.changeLanguage('tr');
    expect(formatNotificationTime(STARTS_AT)).toBe('21 Eki 2026 09:30 UTC');
    expect(notificationBody(withParams('booking_reminder', { startsAt: STARTS_AT })))
      .toBe('Hatırlatma: rezervasyonunuz 21 Eki 2026 09:30 UTC tarihinde başlıyor (24 saat içinde).');
  });

  it('renders the status change with the booking id and ignores a status for another type', async () => {
    expect(notificationBody(withParams('booking_confirmed', { bookingId: 'b-42', status: 'confirmed' }))).toBe('Booking b-42 is now confirmed.');
    expect(notificationBody(withParams('booking_confirmed', { bookingId: 'b-42', status: 'cancelled' }))).toBe('The booking has been confirmed.');
    await i18n.changeLanguage('tr');
    expect(notificationBody(withParams('booking_confirmed', { bookingId: 'b-42', status: 'confirmed' }))).toBe('b-42 numaralı rezervasyon onaylandı.');
  });

  it('keeps names exactly as given', () => {
    expect(notificationBody(withParams('quote_accepted', { customerName: '<b>Zoë & Ünal</b>' }))).toBe('<b>Zoë & Ünal</b> accepted your quote.');
  });
});

describe('notificationBody for older notifications', () => {
  it('uses generic text when parameters are missing', async () => {
    const item = notification('quote_rejected', { reason: 'another_quote_accepted' }, 'Booking 1234 is now confirmed.');
    expect(notificationBody(item)).toBe('Another quote was accepted for this service request.');
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe('Bu hizmet talebi için başka bir teklif kabul edildi.');
  });

  it('reads the booking id, status and start time older rows stored in metadata', async () => {
    expect(notificationBody(notification('booking_completed', { bookingId: 'b-7', status: 'completed' }))).toBe('Booking b-7 is now completed.');
    await i18n.changeLanguage('tr');
    expect(notificationBody(notification('booking_reminder', { bookingId: 'b1', startsAt: STARTS_AT })))
      .toBe('Hatırlatma: rezervasyonunuz 21 Eki 2026 09:30 UTC tarihinde başlıyor (24 saat içinde).');
  });

  it('translates a new service request and follows a language switch', async () => {
    const item = notification('service_request_received', { requestId: 'r1' }, 'A customer sent you a new service request.', 'New service request');
    expect(notificationTitle(item)).toBe('New service request');
    expect(notificationBody(item)).toBe('A customer sent you a new service request.');
    await i18n.changeLanguage('tr');
    expect(notificationTitle(item)).toBe('Yeni hizmet talebi');
    expect(notificationBody(item)).toBe('Bir müşteri size yeni bir hizmet talebi gönderdi.');
    await i18n.changeLanguage('en');
    expect(notificationBody(item)).toBe('A customer sent you a new service request.');
  });

  it('translates fixed bodies and keeps the provider question and unknown types as stored', async () => {
    await i18n.changeLanguage('tr');
    expect(notificationBody(notification('review_reminder'))).toBe('Rezervasyonunuz tamamlandı. Diğer müşterilere yardımcı olmak için bir değerlendirme bırakın.');
    expect(notificationBody(notification('request_information_requested', { requestId: 'r1' }, 'Can you send a photo of the leak?'))).toBe('Can you send a photo of the leak?');
    expect(notificationBody(notification('loyalty_bonus', { params: { amountMinor: 100 } }, 'You earned a bonus.'))).toBe('You earned a bonus.');
  });
});
