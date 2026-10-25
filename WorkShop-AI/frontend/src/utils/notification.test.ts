import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import type { Notification } from '../types/api';
import { notificationBody } from './notification';

const STARTS_AT = '2026-10-21T09:30:00.000Z';

function notification(type: string, metadata: Notification['metadata'] = null, body = 'Stored English body.') {
  return { id: 'n1', type, title: 'Stored title', body, metadata, readAt: null, createdAt: STARTS_AT } as Notification;
}

function withParams(type: string, params: Record<string, unknown>) {
  return notification(type, { bookingId: 'b1', params });
}

afterEach(async () => {
  await i18n.changeLanguage('en');
});

const withParamCases: Array<[string, Record<string, unknown>, string, string]> = [
  ['quote_received', { providerName: 'Ayşe Usta' }, 'Ayşe Usta sent you a quote.', 'Ayşe Usta size bir teklif gönderdi.'],
  ['quote_received', { providerName: 'Ayşe Usta', amountMinor: 250000, currency: 'TRY' },
    'Ayşe Usta sent you a quote of ₺2,500.00.', 'Ayşe Usta size ₺2.500,00 tutarında bir teklif gönderdi.'],
  ['quote_accepted', { customerName: 'Can' }, 'Can accepted your quote.', 'Can teklifinizi kabul etti.'],
  ['quote_rejected', { customerName: 'Can' }, 'Can rejected your quote.', 'Can teklifinizi reddetti.'],
  ['quote_withdrawn', { providerName: 'Ali' }, 'Ali withdrew their quote.', 'Ali teklifini geri çekti.'],
  ['message_received', { senderName: 'Deniz' }, 'Deniz sent you a new marketplace message.', 'Deniz size yeni bir pazar yeri mesajı gönderdi.'],
  ['request_information_requested', { providerName: 'Ali' }, 'Ali asked for more details about your request.', 'Ali talebiniz hakkında daha fazla ayrıntı istedi.'],
  ['request_declined', { providerName: 'Ali' }, 'Ali declined your request.', 'Ali talebinizi reddetti.'],
  ['booking_created', { startsAt: STARTS_AT }, 'Your booking is scheduled for 21 Oct 2026, 09:30 UTC.', 'Rezervasyonunuz 21 Eki 2026 09:30 UTC için planlandı.'],
  ['booking_confirmed', { startsAt: STARTS_AT }, 'Your booking on 21 Oct 2026, 09:30 UTC has been confirmed.', '21 Eki 2026 09:30 UTC tarihli rezervasyonunuz onaylandı.'],
  ['booking_in_progress', { startsAt: STARTS_AT }, 'Your booking on 21 Oct 2026, 09:30 UTC is now in progress.', '21 Eki 2026 09:30 UTC tarihli rezervasyonunuz şu anda devam ediyor.'],
  ['booking_cancelled', { startsAt: STARTS_AT }, 'The booking on 21 Oct 2026, 09:30 UTC was cancelled.', '21 Eki 2026 09:30 UTC tarihli rezervasyon iptal edildi.'],
  ['booking_rescheduled', { startsAt: STARTS_AT }, 'Your booking was moved to 21 Oct 2026, 09:30 UTC.', 'Rezervasyonunuz 21 Eki 2026 09:30 UTC tarihine taşındı.'],
  ['booking_reminder', { startsAt: STARTS_AT }, 'Reminder: your booking starts at 21 Oct 2026, 09:30 UTC (within 24 hours).', 'Hatırlatma: rezervasyonunuz 21 Eki 2026 09:30 UTC tarihinde başlıyor (24 saat içinde).'],
  ['payment_succeeded', { amountMinor: 15050, currency: 'USD' }, 'Payment of US$150.50 was received.', '$150,50 tutarındaki ödeme alındı.'],
  ['payment_refunded', { amountMinor: 90000, currency: 'TRY' }, 'A refund of ₺900.00 was issued to the original card.', '₺900,00 tutarında bir iade orijinal karta yapıldı.'],
];

describe('notificationBody with stored parameters', () => {
  it.each(withParamCases)('renders %s in English and Turkish', async (type, params, english, turkish) => {
    const item = withParams(type, params);
    expect(notificationBody(item)).toBe(english);
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe(turkish);
  });

  it.each([
    ['review_reminder', 'Your booking is complete. Leave a review to help other customers.', 'Rezervasyonunuz tamamlandı. Diğer müşterilere yardımcı olmak için bir değerlendirme bırakın.'],
    ['reference_request_received', 'Another customer would like to hear about your experience.', 'Başka bir müşteri deneyiminizi öğrenmek istiyor.'],
    ['reference_request_accepted', 'A previous customer accepted your reference request.', 'Önceki bir müşteri referans talebinizi kabul etti.'],
    ['reference_request_declined', 'A previous customer declined your reference request.', 'Önceki bir müşteri referans talebinizi reddetti.'],
    ['reference_response_received', 'A previous customer responded to your reference request.', 'Önceki bir müşteri referans talebinizi yanıtladı.'],
  ])('renders the fixed %s body in English and Turkish', async (type, english, turkish) => {
    const item = notification(type, { referenceRequestId: 'r1' });
    expect(notificationBody(item)).toBe(english);
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe(turkish);
  });

  it.each([
    ['booking_confirmed', 'confirmed', 'Booking b-42 is now confirmed.', 'b-42 numaralı rezervasyon onaylandı.'],
    ['booking_in_progress', 'in_progress', 'Booking b-42 is now in progress.', 'b-42 numaralı rezervasyon şu anda devam ediyor.'],
    ['booking_completed', 'completed', 'Booking b-42 is now completed.', 'b-42 numaralı rezervasyon tamamlandı.'],
    ['booking_cancelled', 'cancelled', 'Booking b-42 is now cancelled.', 'b-42 numaralı rezervasyon iptal edildi.'],
  ])('renders the %s status change with the booking id', async (type, status, english, turkish) => {
    const item = withParams(type, { bookingId: 'b-42', status });
    expect(notificationBody(item)).toBe(english);
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe(turkish);
  });

  it('does not use a status param that belongs to another type', () => {
    expect(notificationBody(withParams('booking_confirmed', { bookingId: 'b-42', status: 'cancelled' })))
      .toBe('The booking has been confirmed.');
  });

  it('renders a booking created from an accepted quote', async () => {
    const item = withParams('booking_created', { origin: 'accepted_quote' });
    expect(notificationBody(item)).toBe('A customer created a booking from your accepted quote.');
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe('Bir müşteri kabul edilen teklifinizden bir rezervasyon oluşturdu.');
  });

  it('keeps names exactly as given', () => {
    expect(notificationBody(withParams('quote_accepted', { customerName: '<b>Zoë & Ünal</b>' })))
      .toBe('<b>Zoë & Ünal</b> accepted your quote.');
  });
});

describe('notificationBody for older notifications', () => {
  it.each([
    ['quote_received', null, 'A provider submitted a quote for your service request.', 'Bir hizmet sağlayıcı hizmet talebiniz için teklif gönderdi.'],
    ['quote_accepted', { quoteId: 'q1' }, 'Your quote was accepted.', 'Teklifiniz kabul edildi.'],
    ['quote_rejected', { reason: 'customer_rejected' }, 'Your quote was rejected.', 'Teklifiniz reddedildi.'],
    ['quote_rejected', { reason: 'another_quote_accepted' }, 'Another quote was accepted for this service request.', 'Bu hizmet talebi için başka bir teklif kabul edildi.'],
    ['quote_withdrawn', { quoteId: 'q1' }, 'A provider withdrew a quote for your service request.', 'Bir hizmet sağlayıcı hizmet talebiniz için verdiği teklifi geri çekti.'],
    ['message_received', { conversationId: 'c1' }, 'You received a new marketplace message.', 'Yeni bir pazar yeri mesajı aldınız.'],
    ['request_declined', { requestId: 'r1' }, 'The selected provider declined your service request.', 'Seçilen hizmet sağlayıcı hizmet talebinizi reddetti.'],
    ['booking_created', { bookingId: 'b1' }, 'A new booking was created.', 'Yeni bir rezervasyon oluşturuldu.'],
    ['booking_confirmed', { bookingId: 'b1' }, 'The booking has been confirmed.', 'Rezervasyon onaylandı.'],
    ['booking_in_progress', { bookingId: 'b1' }, 'The booking is now in progress.', 'Rezervasyon şu anda devam ediyor.'],
    ['booking_completed', null, 'Your booking has been marked as completed.', 'Rezervasyonunuz tamamlandı olarak işaretlendi.'],
    ['booking_cancelled', { bookingId: 'b1' }, 'The booking was cancelled.', 'Rezervasyon iptal edildi.'],
    ['booking_rescheduled', { bookingId: 'b1' }, 'The booking was rescheduled.', 'Rezervasyon yeniden planlandı.'],
    ['booking_reminder', { bookingId: 'b1' }, 'Reminder: your booking starts within 24 hours.', 'Hatırlatma: rezervasyonunuz 24 saat içinde başlıyor.'],
    ['payment_succeeded', { paymentId: 'p1' }, 'A payment was received.', 'Bir ödeme alındı.'],
    ['payment_refunded', { paymentId: 'p1', params: { currency: 'TRY' } }, 'A refund was issued to the original card.', 'Orijinal karta bir iade yapıldı.'],
  ] as Array<[string, Notification['metadata'], string, string]>)('shows a generic %s body without parameters', async (type, metadata, english, turkish) => {
    const item = notification(type, metadata, 'Booking 1234 is now confirmed.');
    expect(notificationBody(item)).toBe(english);
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe(turkish);
  });

  it.each([
    ['booking_confirmed', 'confirmed', 'Booking b-7 is now confirmed.', 'b-7 numaralı rezervasyon onaylandı.'],
    ['booking_completed', 'completed', 'Booking b-7 is now completed.', 'b-7 numaralı rezervasyon tamamlandı.'],
  ])('keeps the booking id of an older %s row from its metadata', async (type, status, english, turkish) => {
    const item = notification(type, { bookingId: 'b-7', status }, 'Booking b-7 is now stored.');
    expect(notificationBody(item)).toBe(english);
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe(turkish);
  });

  it('uses generic text when an older row has a status for another type', () => {
    expect(notificationBody(notification('booking_cancelled', { bookingId: 'b-7', status: 'confirmed' })))
      .toBe('The booking was cancelled.');
  });

  it('uses the start time older booking reminders stored in metadata', async () => {
    const item = notification('booking_reminder', { bookingId: 'b1', startsAt: STARTS_AT });
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe('Hatırlatma: rezervasyonunuz 21 Eki 2026 09:30 UTC tarihinde başlıyor (24 saat içinde).');
  });

  it('ignores an invalid stored time', () => {
    expect(notificationBody(withParams('booking_confirmed', { startsAt: 'soon' }))).toBe('The booking has been confirmed.');
  });

  it('keeps the provider question stored as the body of an information request', async () => {
    const item = notification('request_information_requested', { requestId: 'r1' }, 'Can you send a photo of the leak?');
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe('Can you send a photo of the leak?');
  });
});

describe('notificationBody for unknown types', () => {
  it('falls back to the stored body', async () => {
    const item = notification('loyalty_bonus', { params: { amountMinor: 100 } }, 'You earned a bonus.');
    await i18n.changeLanguage('tr');
    expect(notificationBody(item)).toBe('You earned a bonus.');
  });
});

// Every type the backend can send must keep a translated title and body in both languages.
const backendSource = readFileSync(resolve(__dirname, '../../../backend/src/services/notification.service.js'), 'utf8');
const backendTypes = [...backendSource.slice(backendSource.indexOf('NOTIFICATION_TYPES'), backendSource.indexOf('});', backendSource.indexOf('NOTIFICATION_TYPES'))).matchAll(/:\s*'([a-z_]+)'/g)].map((match) => match[1]);

describe('backend notification types', () => {
  it('reads the backend type list', () => {
    expect(backendTypes).toEqual(expect.arrayContaining(['service_request_received', 'payment_refunded', 'quote_received']));
  });

  it.each(['en', 'tr'])('has a translated title for every backend type in %s', async (language) => {
    await i18n.changeLanguage(language);
    for (const type of backendTypes) {
      expect(i18n.exists(`activity.notificationTitles.${type}`), `${language} title for ${type}`).toBe(true);
    }
  });

  it.each(['en', 'tr'])('has a translated body for every backend type in %s', async (language) => {
    await i18n.changeLanguage(language);
    // The provider writes the body of an information request, so it is shown as stored.
    for (const type of backendTypes.filter((type) => type !== 'request_information_requested')) {
      expect(notificationBody(notification(type)), `${language} body for ${type}`).not.toBe('Stored English body.');
    }
  });

  it('shows the new-request and refund notifications in the current language', async () => {
    const request = notification('service_request_received');
    const refund = withParams('payment_refunded', { amountMinor: 18000, currency: 'TRY' });
    expect(notificationBody(request)).toBe('A customer sent you a new service request.');
    expect(notificationBody(refund)).toBe('A refund of ₺180.00 was issued to the original card.');
    await i18n.changeLanguage('tr');
    expect(notificationBody(request)).toBe('Bir müşteri size yeni bir hizmet talebi gönderdi.');
    expect(notificationBody(refund)).toBe('₺180,00 tutarında bir iade orijinal karta yapıldı.');
    expect(i18n.t('activity.notificationTitles.payment_refunded')).toBe('Ödeme iade edildi');
  });
});
