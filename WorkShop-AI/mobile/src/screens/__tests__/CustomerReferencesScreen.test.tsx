import { act, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import { Text } from 'react-native';

import { serviceRequestsApi } from '@/src/api/serviceRequests';
import i18n from '@/src/i18n';
import CustomerReferencesScreen from '@/src/screens/CustomerReferencesScreen';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({}) }));
jest.mock('@expo/vector-icons/MaterialIcons', () => 'MaterialIcons');
jest.mock('@/src/api/serviceRequests', () => ({
  serviceRequestsApi: { listReferenceRequests: jest.fn() },
}));
jest.mock('@/src/api/marketplace', () => ({ marketplaceApi: { provider: jest.fn() } }));

const listReferenceRequests = serviceRequestsApi.listReferenceRequests as jest.Mock;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('switches a visible load error to Turkish without loading again', async () => {
  listReferenceRequests.mockRejectedValue(new Error('offline'));

  await render(
    <I18nextProvider i18n={i18n}>
      <CustomerReferencesScreen header={<Text>Header</Text>} />
    </I18nextProvider>,
  );

  expect(await screen.findByText('Unable to load reference requests.')).toBeTruthy();

  await act(async () => {
    await i18n.changeLanguage('tr');
  });

  expect(screen.getByText('Referans talepleri yüklenemedi.')).toBeTruthy();
  expect(screen.getByText('Gönderilen')).toBeTruthy();
  expect(listReferenceRequests).toHaveBeenCalledTimes(1);
});
