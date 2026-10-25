import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { useEffect } from 'react';
import { Text } from 'react-native';
import { useTranslation } from 'react-i18next';

import { LanguageSelector } from '@/src/components/LanguageSelector';
import i18n from '@/src/i18n';
import { LanguageProvider, useLanguageReady } from '@/src/i18n/LanguageProvider';
import { LANGUAGE_STORAGE_KEY } from '@/src/i18n/languageStorage';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(() => Promise.resolve()),
  deleteItemAsync: jest.fn(),
}));

const getItem = SecureStore.getItemAsync as jest.Mock;
const setItem = SecureStore.setItemAsync as jest.Mock;
let navigationMounts = 0;

// Stands in for the navigation tree: it counts mounts and only renders once startup is ready.
function FakeNavigation() {
  const { t } = useTranslation();
  const ready = useLanguageReady();
  useEffect(() => {
    navigationMounts += 1;
  }, []);
  if (!ready) return <Text>loading</Text>;
  return (
    <>
      <Text testID="home-tab">{t('tabs.home')}</Text>
      <LanguageSelector />
    </>
  );
}

async function renderApp() {
  await render(
    <LanguageProvider>
      <FakeNavigation />
    </LanguageProvider>,
  );
}

beforeEach(async () => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  navigationMounts = 0;
  await i18n.changeLanguage('en');
});

afterEach(() => {
  jest.useRealTimers();
});

// This test runs first on purpose: once a user picks a language in this module,
// later startup reads are ignored for the rest of the app session.
it('restores a saved Turkish choice when the user has not chosen a language', async () => {
  getItem.mockResolvedValue('tr');
  await renderApp();
  await act(async () => {});

  expect(getItem).toHaveBeenCalledWith(LANGUAGE_STORAGE_KEY);
  expect(screen.getByTestId('home-tab')).toHaveTextContent('Ana Sayfa');
  expect(setItem).not.toHaveBeenCalled();
});

it('keeps a newer Turkish choice when a slow startup read later returns English', async () => {
  let resolveSavedRead: (value: string) => void = () => {};
  getItem.mockReturnValue(new Promise<string>((resolve) => { resolveSavedRead = resolve; }));

  // 1. Restoring starts with a delayed storage response.
  await renderApp();
  expect(screen.getByText('loading')).toBeTruthy();

  // 2. The startup timeout expires and the UI appears in English.
  await act(async () => {
    jest.advanceTimersByTime(2000);
  });
  expect(screen.getByTestId('home-tab')).toHaveTextContent('Home');

  // 3. The user selects Turkish.
  await act(async () => {
    fireEvent.press(screen.getByRole('radio', { name: 'Türkçe' }));
  });
  expect(screen.getByTestId('home-tab')).toHaveTextContent('Ana Sayfa');
  expect(setItem).toHaveBeenLastCalledWith(LANGUAGE_STORAGE_KEY, 'tr');

  // 4. The earlier storage read finally resolves with English.
  await act(async () => {
    resolveSavedRead('en');
  });

  // 5. The UI and the saved preference stay Turkish, and navigation was mounted once.
  expect(i18n.language).toBe('tr');
  expect(screen.getByTestId('home-tab')).toHaveTextContent('Ana Sayfa');
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(setItem).not.toHaveBeenCalledWith(LANGUAGE_STORAGE_KEY, 'en');
  expect(navigationMounts).toBe(1);
});
