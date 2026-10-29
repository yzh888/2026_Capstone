import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import { DeviceEventEmitter } from 'react-native';
import i18n from '../../i18n';
import type { ProviderProfile } from '../../types/marketplace';
import { ProviderGettingStarted } from './GettingStarted';

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'account-1', roles: ['provider'] } }) }));

afterEach(async () => { jest.restoreAllMocks(); await i18n.changeLanguage('en'); });

it('switches the tour entry language without starting the tour', async () => {
  await i18n.changeLanguage('en');
  const emit = jest.spyOn(DeviceEventEmitter, 'emit');
  const provider = { id: 'provider-1', userId: 'account-1' } as ProviderProfile;
  await render(<I18nextProvider i18n={i18n}><ProviderGettingStarted provider={provider} activeTotal={0} /></I18nextProvider>);
  expect(screen.getByRole('button', { name: 'Take a quick provider tour' })).toBeTruthy();
  await act(async () => { await i18n.changeLanguage('tr'); });
  const button = screen.getByRole('button', { name: 'Kısa hizmet sağlayıcı turuna çıkın' });
  expect(emit).not.toHaveBeenCalled();
  await fireEvent.press(button);
  expect(emit).toHaveBeenCalledTimes(1);
  expect(emit).toHaveBeenCalledWith('provider-tour:start');
});
