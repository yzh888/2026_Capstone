import { I18nextProvider } from 'react-i18next';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import CustomerServiceComparisonScreen from '../CustomerServiceComparisonScreen';
import { cacheSearchResult, clearComparisonSession, selectedComparisonServices, setComparisonSelection } from '@/src/utils/searchComparison';
import i18n from '@/src/i18n';
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('@expo/vector-icons/MaterialIcons', () => () => null);
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/bottom-tabs', () => ({ useBottomTabBarHeight: () => 80 }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({context: 'page=2'}) }));
beforeEach(async () => {
 clearComparisonSession(); jest.clearAllMocks(); await i18n.changeLanguage('en');
 cacheSearchResult('page=1', {response: {results: [0,1,2].map(i => ({serviceId: `s${i}`, providerId: `p${i}`, title: `Service ${i}`, businessName: `Company ${i}`, priceMinor: 100, currency: 'AUD', ratingCount: 0, verificationStatus: 'verified', distanceKm: null}))}} as any);
 setComparisonSelection('page=1', ['s0','s1','s2']);
 cacheSearchResult('page=2', {response: {results: []}} as any);
});
it('shows off-page selections and routes details and quotes with stored IDs', async () => {
 await render(<I18nextProvider i18n={i18n}><CustomerServiceComparisonScreen /></I18nextProvider>);
 expect(screen.getByText('Service 0')).toBeTruthy();
 await fireEvent.press(screen.getAllByText(i18n.t('search.comparison.viewFullDetails'))[0]);
 expect(router.push).toHaveBeenLastCalledWith({pathname: '/provider-service', params: {providerId: 'p0', serviceId: 's0'}});
 await fireEvent.press(screen.getAllByText(i18n.t('search.comparison.chooseService'))[1]);
 expect(router.push).toHaveBeenLastCalledWith({pathname: '/provider-service', params: {providerId: 'p1', serviceId: 's1', requestQuote: '1'}});
});
it('synchronizes remove, clear and external selection changes', async () => {
 await render(<I18nextProvider i18n={i18n}><CustomerServiceComparisonScreen /></I18nextProvider>);
 await fireEvent.press(screen.getByLabelText(i18n.t('search.mobile.comparison.removeService', {title: 'Service 0'})));
 expect(selectedComparisonServices().map(service => service.serviceId)).toEqual(['s1','s2']);
 await act(async () => { setComparisonSelection('', ['s1']); });
 expect(screen.getByText(i18n.t('search.mobile.comparison.emptyTitle'))).toBeTruthy();
 await fireEvent.press(screen.getByText(i18n.t('search.selection.clear')));
 expect(selectedComparisonServices()).toEqual([]);
});
