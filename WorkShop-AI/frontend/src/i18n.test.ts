import { beforeEach, describe, expect, it } from 'vitest';
import i18n, { initialLanguage } from './i18n';
import en from './locales/en.json';
import tr from './locales/tr.json';

function keys(value: object, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'object' && child !== null ? keys(child, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
}

it('starts in Turkish', () => {
  expect(i18n.t('login.title')).toBe('Tekrar hoş geldiniz');
  expect(document.documentElement.lang).toBe('tr');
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

  it('defaults to Turkish when nothing is saved', () => {
    expect(initialLanguage()).toBe('tr');
  });

  it('restores a saved choice', () => {
    localStorage.setItem('workshop-ai.language', 'en');
    expect(initialLanguage()).toBe('en');
  });

  it('ignores an unknown saved value', () => {
    localStorage.setItem('workshop-ai.language', 'fr');
    expect(initialLanguage()).toBe('tr');
  });

  it('saves the new language and updates <html lang> when it changes', async () => {
    await i18n.changeLanguage('en');
    expect(i18n.t('login.title')).toBe('Welcome back');
    expect(localStorage.getItem('workshop-ai.language')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });
});
