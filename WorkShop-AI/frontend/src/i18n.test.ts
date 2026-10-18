import { beforeEach, describe, expect, it } from 'vitest';
import i18n, { initialLanguage } from './i18n';
import { en, tr } from './locales';

function keys(value: object, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'object' && child !== null ? keys(child, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
}

// Maps each key to its sorted {{placeholders}}, e.g. "booking.when" -> "date,time".
function values(value: object, prefix = ''): Record<string, string> {
  return Object.fromEntries(Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'object' && child !== null
      ? Object.entries(values(child, `${prefix}${key}.`))
      : [[`${prefix}${key}`, [...String(child).matchAll(/{{\s*(\w+)\s*}}/g)].map((match) => match[1]).sort().join(',')]],
  ));
}

it('starts in English', () => {
  expect(i18n.t('login.title')).toBe('Welcome back');
  expect(document.documentElement.lang).toBe('en');
});

describe('translation files', () => {
  it('tr.json and en.json contain the same keys', () => {
    expect(keys(tr)).toEqual(keys(en));
  });

  it('use the same interpolation values in English and Turkish', () => {
    const englishValues = values(en);
    const turkishValues = values(tr);
    // Stripe's decline text is English only, so Turkish shows a general message without it.
    const englishOnlyValues = ['payments.message.stripeReason'];
    const mismatches = Object.keys(englishValues)
      .filter((key) => !englishOnlyValues.includes(key) && englishValues[key] !== turkishValues[key]);
    expect(mismatches).toEqual([]);
  });

  it('contain no empty translations', () => {
    expect(JSON.stringify(tr)).not.toContain('""');
    expect(JSON.stringify(en)).not.toContain('""');
  });
});

describe('language preference', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('tr');
    localStorage.clear();
  });

  it('defaults to English when nothing is saved', () => {
    expect(initialLanguage()).toBe('en');
  });

  it('restores a saved Turkish choice', () => {
    localStorage.setItem('workshop-ai.language', 'tr');
    expect(initialLanguage()).toBe('tr');
  });

  it('ignores an unknown saved value', () => {
    localStorage.setItem('workshop-ai.language', 'fr');
    expect(initialLanguage()).toBe('en');
  });

  it('saves the new language and updates <html lang> when it changes', async () => {
    await i18n.changeLanguage('en');
    expect(i18n.t('login.title')).toBe('Welcome back');
    expect(localStorage.getItem('workshop-ai.language')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });
});
