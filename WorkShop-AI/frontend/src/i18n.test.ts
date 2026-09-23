import { beforeEach, describe, expect, it } from 'vitest';
import i18n, { initialLanguage } from './i18n';
import en from './locales/en.json';
import tr from './locales/tr.json';

function keys(value: object, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'object' && child !== null ? keys(child, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
}

it('starts in English', () => {
  expect(i18n.t('login.title')).toBe('Welcome back');
  expect(document.documentElement.lang).toBe('en');
});

describe('translation files', () => {
  it('tr.json and en.json contain the same keys', () => {
    expect(keys(tr)).toEqual(keys(en));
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
