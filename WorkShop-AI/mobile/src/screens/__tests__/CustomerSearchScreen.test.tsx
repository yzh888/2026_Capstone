import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { I18nextProvider } from 'react-i18next';

import i18n from '@/src/i18n';
import CustomerSearchScreen, { quickPrompts } from '@/src/screens/CustomerSearchScreen';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@expo/vector-icons/MaterialIcons', () => () => null);
jest.mock('@react-navigation/bottom-tabs', () => ({ useBottomTabBarHeight: () => 0 }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/src/components/search/LocationAutocomplete', () => ({ LocationAutocomplete: () => null }));
jest.mock('@/src/api/search', () => ({
  searchApi: { categories: jest.fn(() => Promise.resolve({ categories: [] })) },
}));

const push = router.push as jest.Mock;

async function renderScreen() {
  await render(
    <I18nextProvider i18n={i18n}>
      <CustomerSearchScreen />
    </I18nextProvider>,
  );
}

function searchBox() {
  return screen.getByLabelText(i18n.t('search.home.panelLabel'));
}

async function pressSearch() {
  await act(async () => {
    await fireEvent(searchBox(), 'submitEditing');
  });
}

function submittedQuery() {
  return push.mock.calls.at(-1)[0].params.q;
}

beforeEach(async () => {
  push.mockClear();
  await i18n.changeLanguage('en');
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

it('fills the box with the English query in English without searching', async () => {
  await renderScreen();
  await fireEvent.press(screen.getByText('Affordable plumber tomorrow morning'));

  expect(searchBox().props.value).toBe('Affordable plumber tomorrow morning');
  expect(push).not.toHaveBeenCalled();

  await pressSearch();
  expect(submittedQuery()).toBe('Affordable plumber tomorrow morning');
}, 20000); // the first render of the screen can be slow when the whole suite runs

it('shows Turkish labels but fills and submits the English query in Turkish', async () => {
  await i18n.changeLanguage('tr');
  await renderScreen();

  expect(screen.queryByText('Affordable plumber tomorrow morning')).toBeNull();
  await fireEvent.press(screen.getByText('Yarın sabah uygun fiyatlı tesisatçı'));

  expect(searchBox().props.value).toBe('Affordable plumber tomorrow morning');
  expect(push).not.toHaveBeenCalled();

  await pressSearch();
  expect(submittedQuery()).toBe('Affordable plumber tomorrow morning');
});

it('keeps every prompt query in English with a Turkish label', () => {
  for (const prompt of quickPrompts) {
    expect(i18n.t(prompt.labelKey, { lng: 'en' })).toBe(prompt.query);
    expect(i18n.t(prompt.labelKey, { lng: 'tr' })).not.toBe(prompt.query);
  }
});

it('does not change a typed or prompt-filled query when the language changes', async () => {
  await renderScreen();
  await fireEvent.changeText(searchBox(), 'Kombi bakımı Kadıköy');

  await act(async () => {
    await i18n.changeLanguage('tr');
  });
  expect(searchBox().props.value).toBe('Kombi bakımı Kadıköy');
  await pressSearch();
  expect(submittedQuery()).toBe('Kombi bakımı Kadıköy');

  await fireEvent.press(screen.getByText('Çamaşır makinesi tamiri'));
  await act(async () => {
    await i18n.changeLanguage('en');
  });
  expect(searchBox().props.value).toBe('Washing machine repair');
  expect(push).toHaveBeenCalledTimes(1);
});
