import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import { ApiError } from '@/src/api/client';
import i18n from '@/src/i18n';
import LoginScreen from '../LoginScreen';

const mockLogin = jest.fn();

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@expo/vector-icons/MaterialIcons', () => 'MaterialIcons');
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() } }));
jest.mock('@/src/auth/google', () => ({ obtainGoogleIdToken: jest.fn() }));
jest.mock('@/src/context/AuthContext', () => ({
  useAuth: () => ({ login: mockLogin, loginWithGoogle: jest.fn() }),
}));

function renderLogin() {
  return render(
    <I18nextProvider i18n={i18n}>
      <LoginScreen />
    </I18nextProvider>,
  );
}

beforeEach(async () => {
  mockLogin.mockReset();
  await i18n.changeLanguage('en');
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

it('switches a visible login error to Turkish without submitting again', async () => {
  mockLogin.mockRejectedValue(new ApiError('Email or password is incorrect.', 401, 'INVALID_CREDENTIALS'));
  await renderLogin();

  await fireEvent.changeText(screen.getByLabelText('Email address'), 'person@example.com');
  await fireEvent.changeText(screen.getByLabelText('Password'), 'wrong-password');
  await fireEvent.press(screen.getByRole('button', { name: 'Log in' }));

  expect(await screen.findByText('Email or password is incorrect.')).toBeTruthy();

  await act(async () => {
    await i18n.changeLanguage('tr');
  });

  expect(screen.getByText('E-posta adresi veya şifre hatalı.')).toBeTruthy();
  expect(screen.queryByText('Email or password is incorrect.')).toBeNull();
  expect(mockLogin).toHaveBeenCalledTimes(1);
  // Typed values survive the language change.
  expect(screen.getByLabelText('E-posta adresi').props.value).toBe('person@example.com');
}, 20000); // the first render in a fresh Jest cache can be slow

it('translates a client-side validation message live', async () => {
  await renderLogin();

  await fireEvent.press(screen.getByRole('button', { name: 'Log in' }));
  expect(screen.getByText('Email is required.')).toBeTruthy();

  await act(async () => {
    await i18n.changeLanguage('tr');
  });

  expect(screen.getByText('E-posta adresi zorunludur.')).toBeTruthy();
  expect(mockLogin).not.toHaveBeenCalled();
});
