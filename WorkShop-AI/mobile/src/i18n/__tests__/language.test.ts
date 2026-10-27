import * as SecureStore from 'expo-secure-store';

import i18n, { changeAppLanguage, currentLanguage, DEFAULT_LANGUAGE, formatLocale, restoreSavedLanguage } from '../index';
import { LANGUAGE_STORAGE_KEY, readSavedLanguage } from '../languageStorage';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const getItem = SecureStore.getItemAsync as jest.Mock;
const setItem = SecureStore.setItemAsync as jest.Mock;

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage(DEFAULT_LANGUAGE);
});

it('starts in English', () => {
  expect(DEFAULT_LANGUAGE).toBe('en');
  expect(currentLanguage()).toBe('en');
  expect(i18n.t('tabs.home')).toBe('Home');
  expect(formatLocale()).toBe('en-AU');
});

it('restores a saved Turkish choice', async () => {
  getItem.mockResolvedValue('tr');
  await restoreSavedLanguage();
  expect(getItem).toHaveBeenCalledWith(LANGUAGE_STORAGE_KEY);
  expect(currentLanguage()).toBe('tr');
  expect(i18n.t('tabs.home')).toBe('Ana Sayfa');
  expect(formatLocale()).toBe('tr-TR');
});

it('keeps English when the saved value is invalid or storage fails', async () => {
  getItem.mockResolvedValue('de');
  await restoreSavedLanguage();
  expect(currentLanguage()).toBe('en');

  getItem.mockRejectedValue(new Error('Keychain unavailable'));
  await expect(readSavedLanguage()).resolves.toBeNull();
  await restoreSavedLanguage();
  expect(currentLanguage()).toBe('en');
});

it('saves the choice under its own key and survives a failed write', async () => {
  await changeAppLanguage('tr');
  expect(setItem).toHaveBeenCalledWith(LANGUAGE_STORAGE_KEY, 'tr');

  setItem.mockRejectedValueOnce(new Error('Keychain unavailable'));
  await expect(changeAppLanguage('en')).resolves.toBeUndefined();
  expect(currentLanguage()).toBe('en');
});

it('does not pick Turkish just because the device uses Turkish', async () => {
  const original = Intl.DateTimeFormat;
  jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(((locale?: string, options?: Intl.DateTimeFormatOptions) => new original(locale ?? 'tr-TR', options)) as never);
  getItem.mockResolvedValue(null);
  await restoreSavedLanguage();
  expect(currentLanguage()).toBe('en');
  jest.restoreAllMocks();
});
