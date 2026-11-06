import { act } from 'react';
import { Text } from 'react-native';
import { I18nextProvider } from 'react-i18next';
import { router } from 'expo-router';
import ProviderDashboardScreen from '../ProviderDashboardScreen';
import { providerApi, type ProviderWorkspace } from '../../../api/provider';
import { serviceRequestsApi } from '../../../api/serviceRequests';
import { useAuth } from '../../../context/AuthContext';
import i18n from '../../../i18n';

// Use Expo's installed renderer matching the app's React version.
const { create } = require('react-test-renderer');
let mockFocus: (() => (() => void)) | undefined;
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect: () => (() => void)) => {
    mockFocus = effect;
    require('react').useEffect(effect, [effect]);
  }
}));
jest.mock('@react-navigation/bottom-tabs', () => ({ useBottomTabBarHeight: () => 60 }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@expo/vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('../../../context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../../../api/provider', () => ({ providerApi: { workspace: jest.fn() } }));
jest.mock('../../../api/serviceRequests', () => ({ serviceRequestsApi: { list: jest.fn() } }));
jest.mock('../../../components/onboarding/GettingStarted', () => ({ ProviderGettingStarted: 'ProviderGettingStarted' }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const workspace = (owner = 'account-a'): ProviderWorkspace => ({
  provider: { id: `provider-${owner}`, userId: owner }, services: [{ status: 'active' }],
  servicesPagination: { page: 1, limit: 50, total: 82, totalPages: 2 },
  availability: [], serviceAreas: [], categories: [], portfolio: [], credentials: [],
} as unknown as ProviderWorkspace);
let view: any;
beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('en');
  jest.mocked(useAuth).mockReturnValue({ user: { id: 'account-a', displayName: 'Pat' } } as ReturnType<typeof useAuth>);
  jest.mocked(providerApi.workspace).mockResolvedValue(workspace());
  jest.mocked(serviceRequestsApi.list).mockResolvedValue({ serviceRequests: [] } as never);
});
afterEach(async () => {
  if (view) await act(async () => { view.unmount(); });
  view = null;
  await i18n.changeLanguage('en');
});

it('keeps localized dashboard text and reloads when the page regains focus', async () => {
  await act(async () => { view = create(<I18nextProvider i18n={i18n}><ProviderDashboardScreen /></I18nextProvider>); });
  expect(view.root.findAllByType(Text).map((node: any) => node.props.children).flat().join(' ')).toContain(i18n.t('providerWorkspace.mobileDashboard.welcome', { name: 'Pat' }));
  expect(view.root.findByType('ProviderGettingStarted').props.activeTotal).toBe(82);
  await act(async () => { mockFocus!(); });
  expect(providerApi.workspace).toHaveBeenCalledTimes(2);
  await act(async () => { await i18n.changeLanguage('tr'); });
  expect(view.root.findAllByType(Text).map((node: any) => node.props.children).flat().join(' ')).toContain(i18n.t('providerWorkspace.mobileDashboard.welcome', { name: 'Pat' }));
},
  10_000,
);

it('ignores a late dashboard response after switching accounts', async () => {
  let release!: (value: ProviderWorkspace) => void;
  jest.mocked(providerApi.workspace).mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
  await act(async () => { view = create(<I18nextProvider i18n={i18n}><ProviderDashboardScreen /></I18nextProvider>); });
  jest.mocked(useAuth).mockReturnValue({ user: { id: 'account-b', displayName: 'Sam' } } as ReturnType<typeof useAuth>);
  jest.mocked(providerApi.workspace).mockResolvedValue(workspace('account-b'));
  await act(async () => { view.update(<I18nextProvider i18n={i18n}><ProviderDashboardScreen /></I18nextProvider>); });
  await act(async () => { release(workspace()); });
  expect(view.root.findByType('ProviderGettingStarted').props.provider.userId).toBe('account-b');
});

it('opens demand forecast from the full-width planning card', async () => {
  await act(async () => { view = create(<I18nextProvider i18n={i18n}><ProviderDashboardScreen /></I18nextProvider>); });
  const entry = view.root.findAll((node: any) => node.props.accessibilityLabel === i18n.t('providerWorkspace.demandForecast.openLabel'))[0];
  await act(async () => { entry.props.onPress(); });
  expect(router.push).toHaveBeenCalledWith('/(provider)/demand-forecast');
});
