import { act, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import { marketplaceApi } from '@/src/api/marketplace';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import i18n from '@/src/i18n';
import ProviderRequestDetailScreen from '@/src/screens/provider/ProviderRequestDetailScreen';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({ requestId: 'request-1' }) }));
jest.mock('@react-navigation/bottom-tabs', () => ({ useBottomTabBarHeight: () => 0 }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: unknown }) => children }));
jest.mock('@expo/vector-icons/MaterialIcons', () => 'MaterialIcons');
jest.mock('@/src/context/SupportContext', () => ({ useSupport: () => ({ conversations: [], refreshConversations: jest.fn() }) }));
jest.mock('@/src/api/support', () => ({ supportApi: { allConversations: jest.fn(async () => []) } }));
jest.mock('@/src/api/marketplace', () => ({ marketplaceApi: { categories: jest.fn(), locations: jest.fn() } }));
jest.mock('@/src/api/serviceRequests', () => ({
  serviceRequestsApi: { get: jest.fn(), listQuotes: jest.fn(), updateProviderResponse: jest.fn(), requestInformation: jest.fn() },
}));

const get = serviceRequestsApi.get as jest.Mock;

function declinedRequest(reason: string | null, note: string | null) {
  return {
    id: 'request-1', customerId: 'customer-1', providerId: 'provider-1', serviceId: null, categoryId: null, locationId: null,
    rawQuery: 'Fix the sink', description: null, budgetMinMinor: null, budgetMaxMinor: null, currency: 'TRY',
    preferredStartAt: null, preferredEndAt: null, urgency: 'normal', status: 'closed',
    createdAt: '2035-01-01T00:00:00Z', updatedAt: '2035-01-01T00:00:00Z',
    providerResponseStatus: 'declined', providerResponseReason: reason, providerResponseNote: note,
    providerResponseUpdatedAt: '2035-01-01T00:00:00Z',
  };
}

beforeEach(() => {
  (marketplaceApi.categories as jest.Mock).mockResolvedValue({ categories: [] });
  (marketplaceApi.locations as jest.Mock).mockResolvedValue({ locations: [] });
  (serviceRequestsApi.listQuotes as jest.Mock).mockResolvedValue({ quotes: [], pagination: { page: 1, limit: 1, total: 0, totalPages: 0 } });
});

afterEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('en');
});

async function renderScreen() {
  await render(
    <I18nextProvider i18n={i18n}>
      <ProviderRequestDetailScreen />
    </I18nextProvider>,
  );
}

it('shows a preset decline code in the selected language without loading again', async () => {
  get.mockResolvedValue({ serviceRequest: declinedRequest('service_area', 'Outside my service area') });
  await renderScreen();
  expect(await screen.findByText('Outside my service area')).toBeTruthy();

  await act(async () => {
    await i18n.changeLanguage('tr');
  });

  expect(screen.getByText('Hizmet bölgemin dışında')).toBeTruthy();
  expect(get).toHaveBeenCalledTimes(1);
});

it('keeps an Other note and a note without a code exactly as stored', async () => {
  get.mockResolvedValue({ serviceRequest: declinedRequest('other', 'Outside my service area') });
  await i18n.changeLanguage('tr');
  await renderScreen();
  expect(await screen.findByText('Outside my service area')).toBeTruthy();
  expect(screen.queryByText('Hizmet bölgemin dışında')).toBeNull();
});
