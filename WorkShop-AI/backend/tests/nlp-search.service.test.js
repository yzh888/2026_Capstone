const { parseSearchText } = require('../src/services/nlp-search.service');

const now = new Date('2024-06-10T12:00:00Z');
const today = '2024-06-10';
const tomorrow = '2024-06-11';

describe('parseSearchText date and time', () => {
  test('recognises "today" on its own', () => {
    const result = parseSearchText('today gardener', now);
    expect(result.availableOn).toBe(today);
    expect(result.availableTime).toBeUndefined();
    expect(result.keywords).toBe('gardener');
  });

  test('recognises "tomorrow" on its own', () => {
    const result = parseSearchText('tomorrow gardener', now);
    expect(result.availableOn).toBe(tomorrow);
    expect(result.keywords).toBe('gardener');
  });

  test.each([
    ['this morning', '09:00'],
    ['this afternoon', '14:00'],
    ['this evening', '18:00'],
  ])('"%s" infers availableOn as today plus availableTime %s', (phrase, time) => {
    const result = parseSearchText(`gardener ${phrase}`, now);
    expect(result.availableOn).toBe(today);
    expect(result.availableTime).toBe(time);
    expect(result.keywords).toBe('gardener');
  });

  test.each([
    ['tomorrow morning', tomorrow, '09:00'],
    ['tomorrow afternoon', tomorrow, '14:00'],
    ['tomorrow evening', tomorrow, '18:00'],
    ['today evening', today, '18:00'],
  ])('a time word combined with a date word uses that date: "%s"', (phrase, expectedDate, time) => {
    const result = parseSearchText(`gardener ${phrase}`, now);
    expect(result.availableOn).toBe(expectedDate);
    expect(result.availableTime).toBe(time);
    expect(result.keywords).toBe('gardener');
  });

  test.each(['morning', 'afternoon', 'evening'])(
    'a standalone time word "%s" with no date context stays in the keywords instead of becoming an unusable availableTime',
    (word) => {
      const result = parseSearchText(`gardener available ${word}`, now);
      expect(result.availableOn).toBeUndefined();
      expect(result.availableTime).toBeUndefined();
      expect(result.keywords).toBe(`gardener available ${word}`);
    },
  );

  test('is case-insensitive', () => {
    const result = parseSearchText('TOMORROW Morning gardener', now);
    expect(result.availableOn).toBe(tomorrow);
    expect(result.availableTime).toBe('09:00');
    expect(result.keywords).toBe('gardener');
  });

  test('does not match a word that only contains a recognised word as a substring', () => {
    const result = parseSearchText('tomorrowland gardener', now);
    expect(result.availableOn).toBeUndefined();
    expect(result.keywords).toBe('tomorrowland gardener');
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

describe('parseSearchText category intent', () => {
  test.each([
    ['electrician', 'electrician'],
    ['electricians', 'electrician'],
    ['plumber', 'plumbing'],
    ['plumbing', 'plumbing'],
    ['cleaner', 'cleaning'],
    ['cleaning', 'cleaning'],
    ['locksmith', 'locksmith'],
    ['air conditioner', 'air-conditioner-maintenance'],
    ['air conditioning', 'air-conditioner-maintenance'],
    ['AC maintenance', 'air-conditioner-maintenance'],
    ['washing machine', 'home-appliance-repair'],
    ['appliance repair', 'home-appliance-repair'],
  ])('recognises "%s" as categorySlug %s', (phrase, slug) => {
    const result = parseSearchText(phrase, now);
    expect(result.categorySlug).toBe(slug);
  });

  test('leaves no stray article behind after removing a category phrase', () => {
    const result = parseSearchText('I need a plumber', now);
    expect(result.categorySlug).toBe('plumbing');
    expect(result.keywords).toBe('');
  });

  test('recognises "repair my washing machine" as one home-appliance-repair phrase', () => {
    const result = parseSearchText('repair my washing machine', now);
    expect(result.categorySlug).toBe('home-appliance-repair');
    expect(result.keywords).toBe('');
  });

  test('does not recognise a category that is not in the project seed', () => {
    const result = parseSearchText('gardener needed', now);
    expect(result.categorySlug).toBeUndefined();
    expect(result.keywords).toBe('gardener needed');
  });

  test.each(['Pet Grooming', 'pet-grooming'])(
    'recognises available category name or slug "%s" from the catalogue',
    (phrase) => {
      const categories = [{ name: 'Pet Grooming', slug: 'pet-grooming' }];
      const result = parseSearchText(`I need ${phrase}`, now, categories);
      expect(result.categorySlug).toBe('pet-grooming');
      expect(result.keywords).toBe('');
    },
  );

  test('does not infer a category omitted from the available catalogue', () => {
    const result = parseSearchText('pet grooming', now, []);
    expect(result.categorySlug).toBeUndefined();
    expect(result.keywords).toBe('pet grooming');
  });

  test('does not infer an explicitly inactive category', () => {
    const categories = [{ name: 'Pet Grooming', slug: 'pet-grooming', isActive: false }];
    const result = parseSearchText('pet grooming', now, categories);
    expect(result.categorySlug).toBeUndefined();
    expect(result.keywords).toBe('pet grooming');
  });

  test('keeps a seeded alias only while its category is available', () => {
    const available = parseSearchText('plumber', now, [{ name: 'Plumbing', slug: 'plumbing' }]);
    const unavailable = parseSearchText('plumber', now, []);
    expect(available.categorySlug).toBe('plumbing');
    expect(available.keywords).toBe('');
    expect(unavailable.categorySlug).toBeUndefined();
    expect(unavailable.keywords).toBe('plumber');
  });
});

describe('parseSearchText "near me" and "affordable"', () => {
  test('recognises and removes "near me"', () => {
    const result = parseSearchText('electrician near me', now);
    expect(result.nearMe).toBe(true);
    expect(result.keywords).toBe('');
  });

  test('nearMe is false when "near me" is absent', () => {
    const result = parseSearchText('electrician', now);
    expect(result.nearMe).toBe(false);
  });

  test('recognises "affordable" as a hint to sort by price, and removes it', () => {
    const result = parseSearchText('affordable plumber', now);
    expect(result.sort).toBe('price_asc');
    expect(result.keywords).toBe('');
  });

  test('sort is undefined when "affordable" is absent', () => {
    const result = parseSearchText('plumber', now);
    expect(result.sort).toBeUndefined();
  });
});

describe('parseSearchText ordinary keywords', () => {
  test('leaves ordinary words untouched when nothing is recognised', () => {
    const result = parseSearchText('cheap reliable gardener', now);
    expect(result.availableOn).toBeUndefined();
    expect(result.availableTime).toBeUndefined();
    expect(result.categorySlug).toBeUndefined();
    expect(result.keywords).toBe('cheap reliable gardener');
  });

  test('genuinely unrecognised words stay in the keywords alongside a recognised category', () => {
    const result = parseSearchText('cheap reliable electrician', now);
    expect(result.categorySlug).toBe('electrician');
    expect(result.keywords).toBe('cheap reliable');
  });
});

describe('parseSearchText the three Week 5 example sentences', () => {
  test('"Electrician near me"', () => {
    const result = parseSearchText('Electrician near me', now);
    expect(result.categorySlug).toBe('electrician');
    expect(result.nearMe).toBe(true);
    expect(result.keywords).toBe('');
  });

  test('"I need someone to repair my washing machine."', () => {
    const result = parseSearchText('I need someone to repair my washing machine.', now);
    expect(result.categorySlug).toBe('home-appliance-repair');
    expect(result.keywords).toBe('');
  });

  test('"I need an affordable plumber tomorrow morning."', () => {
    const result = parseSearchText('I need an affordable plumber tomorrow morning.', now);
    expect(result.categorySlug).toBe('plumbing');
    expect(result.sort).toBe('price_asc');
    expect(result.availableOn).toBe(tomorrow);
    expect(result.availableTime).toBe('09:00');
    expect(result.keywords).toBe('');
  });
});
