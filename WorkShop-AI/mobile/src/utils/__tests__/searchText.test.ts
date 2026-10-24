import i18n from '@/src/i18n';
import {
  categoryLabel,
  formatRating,
  initialsText,
  rankingReasonText,
  serverText,
  SORT_OPTIONS,
  upperText,
  verificationLabel,
  weekdayName,
} from '@/src/utils/searchText';
import { formatLocationLabel } from '@/src/utils/location';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('serverText', () => {
  it('translates a known code and keeps the server text in English', async () => {
    const server = 'Suitable services were found.';
    expect(serverText('recommendation', 'found', server)).toBe(server);
    await i18n.changeLanguage('tr');
    expect(serverText('recommendation', 'found', server)).toBe('Uygun hizmetler bulundu.');
  });

  it('falls back to the server text for a missing or unknown code', async () => {
    await i18n.changeLanguage('tr');
    expect(serverText('suggestions', undefined, 'Garden help')).toBe('Garden help');
    expect(serverText('suggestions', null, 'Garden help')).toBe('Garden help');
    expect(serverText('suggestions', 'futureCode', 'Garden help')).toBe('Garden help');
  });
});

describe('rankingReasonText', () => {
  it('fills the numbers from the code params in the current language', async () => {
    const reason = 'Within service area (2.5 km away)';
    const code = { code: 'withinServiceArea', params: { distanceKm: 2.5 } };
    expect(rankingReasonText(reason, code)).toBe(reason);
    await i18n.changeLanguage('tr');
    expect(rankingReasonText(reason, code)).toBe('Hizmet alanı içinde (2,5 km uzaklıkta)');
  });

  it('formats an overlap percentage', async () => {
    await i18n.changeLanguage('tr');
    const text = rankingReasonText('Partially available during the requested time (50% overlap)', {
      code: 'partiallyAvailable',
      params: { overlapPercent: 50 },
    });
    expect(text).toContain('kısmen müsait');
    expect(text).toContain('50');
  });

  it('keeps an uncoded reason exactly as sent', async () => {
    await i18n.changeLanguage('tr');
    expect(rankingReasonText('Custom server reason', { code: null, params: {} })).toBe('Custom server reason');
    expect(rankingReasonText('Custom server reason')).toBe('Custom server reason');
  });
});

describe('labels', () => {
  it('translates seeded categories by slug and keeps other names', async () => {
    await i18n.changeLanguage('tr');
    expect(categoryLabel('Plumbing', 'plumbing')).toBe('Tesisat');
    expect(categoryLabel('Home Appliance Repair')).toBe('Ev Aletleri Tamiri');
    expect(categoryLabel('Pet Grooming', 'pet-grooming')).toBe('Pet Grooming');
  });

  it('labels verification statuses without changing unknown values', async () => {
    expect(verificationLabel('verified')).toBe('Verified');
    await i18n.changeLanguage('tr');
    expect(verificationLabel('verified')).toBe('Doğrulanmış');
    expect(verificationLabel('pending')).toBe('Beklemede');
    expect(verificationLabel('mystery')).toBe('mystery');
    expect(verificationLabel(null)).toBe('Belirtilmemiş');
  });

  it('keeps canonical sort values and translates their labels', async () => {
    expect(SORT_OPTIONS.map((option) => option.value)).toEqual([
      'newest', 'price_asc', 'price_desc', 'rating_desc', 'distance_asc',
    ]);
    await i18n.changeLanguage('tr');
    expect(SORT_OPTIONS.map((option) => i18n.t(option.labelKey))).toEqual([
      'En yeni', 'Fiyat ↑', 'Fiyat ↓', 'Puan', 'Mesafe',
    ]);
  });

  it('uses the translated service-area fallback for locations', async () => {
    expect(formatLocationLabel(null)).toBe('Service area');
    expect(formatLocationLabel({ city: 'İzmir', district: 'Karşıyaka' })).toBe('Karşıyaka, İzmir');
    await i18n.changeLanguage('tr');
    expect(formatLocationLabel({ city: ' ', district: null })).toBe('Hizmet bölgesi');
  });
});

describe('formatting', () => {
  it('formats ratings with the language decimal separator', async () => {
    expect(formatRating(4)).toBe('4.0');
    await i18n.changeLanguage('tr');
    expect(formatRating(4.56)).toBe('4,6');
  });

  it('upper-cases with Turkish rules', async () => {
    expect(upperText('istanbul')).toBe('ISTANBUL');
    await i18n.changeLanguage('tr');
    expect(upperText('istanbul ılık')).toBe('İSTANBUL ILIK');
    expect(initialsText('iş ılık')).toBe('İI');
    expect(upperText(i18n.t('search.mobileHome.eyebrow'))).toBe('TEKRAR HOŞ GELDİNİZ');
  });

  it('names weekdays in the current language', async () => {
    expect(weekdayName(0)).toBe('Sunday');
    expect(weekdayName(6)).toBe('Saturday');
    await i18n.changeLanguage('tr');
    expect(weekdayName(1)).toBe('Pazartesi');
    expect(weekdayName(4)).toBe('Perşembe');
  });
});
