import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import { router } from 'expo-router';
import i18n from '@/src/i18n';
import CustomerSearchResultsScreen from '../CustomerSearchResultsScreen';
import { cacheSearchResult, clearComparisonSession, setComparisonSelection } from '@/src/utils/searchComparison';
import { searchWithWebBehavior } from '@/src/api/search';
import type { SearchResult } from '@/src/types/search';

jest.mock('expo-secure-store', () => ({getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn()}));
jest.mock('@expo/vector-icons/MaterialIcons', () => () => null);
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/bottom-tabs', () => ({useBottomTabBarHeight: () => 80}));
jest.mock('expo-router', () => ({router: {push: jest.fn(), replace: jest.fn(), back: jest.fn()}, useLocalSearchParams: () => ({})}));
jest.mock('@/src/components/search/SearchFiltersModal', () => ({SearchFiltersModal: () => null}));
jest.mock('@/src/api/search', () => ({ searchApi: {categories: jest.fn(async () => ({categories: []}))}, searchWithWebBehavior: jest.fn() }));
const services = [0, 1, 2].map(i => ({
 serviceId: `s${i}`, providerId: `p${i}`, title: `Service ${i} with a very long service name for small screens`, businessName: `Business ${i}`,
 description: '', categoryName: 'Cleaning', categoryId: 'c', priceMinor: 100, currency: 'AUD', ratingCount: 0, ratingAverage: 0,
 verificationStatus: 'verified', distanceKm: null, createdAt: '',
} as SearchResult));
const result = {source: 'database' as const, response: {results: services, pagination: {page: 1, totalPages: 1, total: 3, limit: 10}}};
beforeEach(async () => {
 clearComparisonSession(); jest.clearAllMocks(); await i18n.changeLanguage('en');
 (searchWithWebBehavior as jest.Mock).mockResolvedValue(result);
 cacheSearchResult('seed', result);
});
async function show(count: number) {
 setComparisonSelection('seed', services.slice(0, count).map(service => service.serviceId));
 return await render(<I18nextProvider i18n={i18n}><CustomerSearchResultsScreen /></I18nextProvider>);
}
async function layoutAndScroll(view: Awaited<ReturnType<typeof show>>, scrollY: number) {
 await fireEvent(screen.getByTestId('comparison-panel'), 'layout', {nativeEvent: {layout: {y: 300, height: 200, width: 288, x: 0}}});
 const button = within(screen.getByTestId('comparison-panel')).getByRole('button', {name: 'Start comparison'});
 await fireEvent(button, 'layout', {nativeEvent: {layout: {y: 150, height: 48, width: 268, x: 10}}});
 await fireEvent.scroll(screen.getByTestId('search-results-list'), {nativeEvent: {contentOffset: {y: scrollY}}});
}
it('has no empty panel or floating entry when nothing is selected', async () => {
 await show(0);
 expect(screen.queryByTestId('comparison-panel')).toBeNull();
 expect(screen.queryByTestId('comparison-floating-entry')).toBeNull();
});
it('shows a short hint, full accessible names and a clearly disabled action for one selection', async () => {
 const view = await show(1);
 expect(screen.getByText('Selected 1/3')).toBeTruthy();
 expect(screen.getByText('Select 1 more to compare')).toBeTruthy();
 expect(screen.getByText('Start comparison')).toBeDisabled();
 expect(screen.getByLabelText(`${services[0].title} — Business 0`).props.numberOfLines).toBe(1);
 await layoutAndScroll(view, 800);
 expect(screen.queryByTestId('comparison-floating-entry')).toBeNull();
});
it.each([2,3])('shows the floating entry only after the inline action scrolls away (%i selected)', async count => {
 const view = await show(count);
 expect(screen.getByText('Start comparison')).toBeEnabled();
 await layoutAndScroll(view, 513); // button bottom is 16 + 300 + 150 + 48 = 514
 expect(screen.queryByTestId('comparison-floating-entry')).toBeNull();
 await layoutAndScroll(view, 514);
 const floating = screen.getByTestId('comparison-floating-entry');
 await fireEvent.press(within(floating).getByText('Start comparison'));
 expect(router.push).toHaveBeenCalledWith({pathname: '/compare-services', params: {context: expect.any(String)}});
 await layoutAndScroll(view, 200);
 expect(screen.queryByTestId('comparison-floating-entry')).toBeNull();
});
it('removes and clears immediately, hides the floating entry, and translates the compact copy', async () => {
 const view = await show(2);
 await layoutAndScroll(view, 800);
 await fireEvent.press(screen.getByLabelText(`Remove ${services[0].title} — Business 0 from comparison`));
 expect(screen.getByText('Selected 1/3')).toBeTruthy();
 expect(screen.queryByTestId('comparison-floating-entry')).toBeNull();
 await act(async () => { await i18n.changeLanguage('tr'); });
 expect(screen.getByText('Karşılaştırmak için 1 hizmet daha seçin')).toBeTruthy();
 expect(screen.getByText('Karşılaştırmayı başlat')).toBeDisabled();
 await fireEvent.press(screen.getByText('Temizle'));
 expect(screen.queryByTestId('comparison-panel')).toBeNull();
});
