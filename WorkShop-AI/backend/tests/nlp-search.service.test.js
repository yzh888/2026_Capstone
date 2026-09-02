const { parseSearchText } = require('../src/services/nlp-search.service');

const now = new Date('2024-06-10T12:00:00Z');
const today = '2024-06-10';
const tomorrow = '2024-06-11';

describe('parseSearchText', () => {
  test('recognises "today" on its own', () => {
    const result = parseSearchText('today plumber', now);
    expect(result.availableOn).toBe(today);
    expect(result.availableTime).toBeUndefined();
    expect(result.keywords).toBe('plumber');
  });

  test('recognises "tomorrow" on its own', () => {
    const result = parseSearchText('tomorrow plumber', now);
    expect(result.availableOn).toBe(tomorrow);
    expect(result.keywords).toBe('plumber');
  });

  test.each([
    ['this morning', '09:00'],
    ['this afternoon', '14:00'],
    ['this evening', '18:00'],
  ])('"%s" infers availableOn as today plus availableTime %s', (phrase, time) => {
    const result = parseSearchText(`electrician ${phrase}`, now);
    expect(result.availableOn).toBe(today);
    expect(result.availableTime).toBe(time);
    expect(result.keywords).toBe('electrician');
  });

  test.each([
    ['tomorrow morning', tomorrow, '09:00'],
    ['tomorrow afternoon', tomorrow, '14:00'],
    ['tomorrow evening', tomorrow, '18:00'],
    ['today evening', today, '18:00'],
  ])('a time word combined with a date word uses that date: "%s"', (phrase, expectedDate, time) => {
    const result = parseSearchText(`cleaner ${phrase}`, now);
    expect(result.availableOn).toBe(expectedDate);
    expect(result.availableTime).toBe(time);
    expect(result.keywords).toBe('cleaner');
  });

  test.each(['morning', 'afternoon', 'evening'])(
    'a standalone time word "%s" with no date context stays in the keywords instead of becoming an unusable availableTime',
    (word) => {
      const result = parseSearchText(`electrician available ${word}`, now);
      expect(result.availableOn).toBeUndefined();
      expect(result.availableTime).toBeUndefined();
      expect(result.keywords).toBe(`electrician available ${word}`);
    },
  );

  test('is case-insensitive', () => {
    const result = parseSearchText('TOMORROW Morning cleaner', now);
    expect(result.availableOn).toBe(tomorrow);
    expect(result.availableTime).toBe('09:00');
    expect(result.keywords).toBe('cleaner');
  });

  test('does not match a word that only contains a recognised word as a substring', () => {
    const result = parseSearchText('tomorrowland electrician', now);
    expect(result.availableOn).toBeUndefined();
    expect(result.keywords).toBe('tomorrowland electrician');
  });

  test('leaves ordinary words untouched when nothing is recognised', () => {
    const result = parseSearchText('cheap reliable electrician', now);
    expect(result.availableOn).toBeUndefined();
    expect(result.availableTime).toBeUndefined();
    expect(result.keywords).toBe('cheap reliable electrician');
  });

  test('collapses extra whitespace left behind after removing recognised words', () => {
    const result = parseSearchText('  this   morning  ', now);
    expect(result.keywords).toBe('');
  });
});

describe('parseSearchText local date vs UTC date', () => {
  const originalTz = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = 'Australia/Sydney';
  });

  afterAll(() => {
    process.env.TZ = originalTz;
  });

  test('"today" uses the local calendar date, not the UTC date, near a UTC day boundary', () => {
    // 2026-09-02T14:30:00Z is 2026-09-03 00:30 in Sydney (UTC+10/+11) — past local
    // midnight but still the same UTC day. A UTC-based implementation would wrongly
    // answer with the previous day.
    const lateNightUtc = new Date('2026-09-02T14:30:00Z');
    const result = parseSearchText('today plumber', lateNightUtc);
    expect(result.availableOn).toBe('2026-09-03');
  });
});
