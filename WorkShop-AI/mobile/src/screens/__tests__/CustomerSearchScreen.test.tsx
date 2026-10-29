import { regionCurrency } from '../../utils/currencies';
import { searchApi } from '@/src/api/search';
import { rememberSearchConditions, clearSearchConditions } from '@/src/utils/searchNavigation';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { I18nextProvider } from 'react-i18next';

import i18n from '@/src/i18n';
import CustomerSearchScreen, { quickPrompts } from '@/src/screens/CustomerSearchScreen';

jest.mock('@react-native-community/datetimepicker', () => { const {View}=require('react-native'); return (props:any)=><View testID="search-date-picker" {...props}/>; });

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@expo/vector-icons/MaterialIcons', () => () => null);
jest.mock('@react-navigation/bottom-tabs', () => ({ useBottomTabBarHeight: () => 0 }));
let mockRouteParams: Record<string,string> = {};
jest.mock('expo-router', () => ({ router: { push: jest.fn(), setParams: jest.fn() }, useLocalSearchParams: () => mockRouteParams }));
jest.mock('@/src/components/search/LocationAutocomplete', () => ({ LocationAutocomplete: ({onChange}:any) => { const {Pressable,Text}=require('react-native'); return <><Pressable onPress={()=>onChange({label:'Sydney',latitude:-33,longitude:151})}><Text>Pick Sydney</Text></Pressable><Pressable onPress={()=>onChange(null)}><Text>Edit location</Text></Pressable></>; } }));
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
  push.mockClear(); mockRouteParams={}; clearSearchConditions();
  (searchApi.categories as jest.Mock).mockResolvedValue({categories:[{id:'cleaning-id',name:'Cleaning',slug:'cleaning',isActive:true}]});
  await i18n.changeLanguage('en');
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

it('fills the box with the English query in English without searching', async () => {
  await renderScreen();
  await fireEvent.press(screen.getByText('House cleaning'));

  expect(searchBox().props.value).toBe('House cleaning');
  expect(push).not.toHaveBeenCalled();

  await pressSearch();
  expect(submittedQuery()).toBe('House cleaning');
}, 20000); // the first render of the screen can be slow when the whole suite runs

it('shows Turkish labels but fills and submits the English query in Turkish', async () => {
  await i18n.changeLanguage('tr');
  await renderScreen();

  expect(screen.queryByText('House cleaning')).toBeNull();
  await fireEvent.press(screen.getByText('Ev temizliği'));

  expect(searchBox().props.value).toBe('House cleaning');
  expect(push).not.toHaveBeenCalled();

  await pressSearch();
  expect(submittedQuery()).toBe('House cleaning');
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

  await fireEvent.press(screen.getByText('Ev aletleri tamiri'));
  await act(async () => {
    await i18n.changeLanguage('en');
  });
  expect(searchBox().props.value).toBe('Appliance repair');
  expect(push).toHaveBeenCalledTimes(1);
});

it('allows default browsing with no conditions and a whitespace-only keyword',async()=>{
 await renderScreen(); await fireEvent.changeText(searchBox(),'   ');await pressSearch();expect(push).toHaveBeenLastCalledWith({pathname:'/search-results',params:{page:'1',currency:regionCurrency()}});
});
it('allows category-only searches and preserves location, schedule and filters',async()=>{
 mockRouteParams={location:'Sydney',lat:'-33',lng:'151',radiusKm:'20',availableOn:'2030-01-10',availableTime:'09:00',minRating:'4',page:'9'};
 await renderScreen();await fireEvent.press(screen.getByText('Cleaning'));
 expect(push.mock.calls.at(-1)[0].params).toMatchObject({categoryId:'cleaning-id',location:'Sydney',lat:'-33',lng:'151',radiusKm:'20',availableOn:'2030-01-10',minRating:'4',page:'1'});
 expect(push.mock.calls.at(-1)[0].params.q).toBeUndefined();
});
it('allows location-only searches, then clears stale coordinates/radius/distance sort on editing',async()=>{
 mockRouteParams={location:'Sydney',lat:'-33',lng:'151',radiusKm:'20',sort:'distance_asc'};
 await renderScreen();await pressSearch();expect(push.mock.calls.at(-1)[0].params.lat).toBe('-33');
 await fireEvent.press(screen.getByText('Edit location'));await pressSearch();
 for(const key of ['location','lat','lng','radiusKm','sort'])expect(push.mock.calls.at(-1)[0].params[key]).toBeUndefined();
});
it('restores committed result conditions on back/tab return without repeating category requests',async()=>{
 await renderScreen();const calls=(searchApi.categories as jest.Mock).mock.calls.length;
 await act(async()=>rememberSearchConditions({q:'Electrician',location:'Sydney',lat:'-33',lng:'151',radiusKm:'50',availableOn:'2030-01-10',availableTime:'14:00',sort:'price_asc',page:'2'}));
 expect(searchBox().props.value).toBe('Electrician');await pressSearch();expect(push.mock.calls.at(-1)[0].params).toMatchObject({q:'Electrician',radiusKm:'50',availableOn:'2030-01-10',sort:'price_asc',page:'1'});
 expect((searchApi.categories as jest.Mock).mock.calls.length).toBe(calls);
});
it('offers only a date and drops an old time when submitting',async()=>{
 mockRouteParams={availableOn:'2030-01-09',availableTime:'09:00'};
 await renderScreen();expect(screen.queryByLabelText('Time of day')).toBeNull();
 await fireEvent.press(screen.getByRole('button',{name:/Specific date:/}));
 const picker=screen.getByTestId('search-date-picker');expect(picker.props.minimumDate.getHours()).toBe(0);
 await fireEvent(picker,'onChange',{type:'set'},new Date(2030,0,10));await pressSearch();
 expect(push.mock.calls.at(-1)[0].params.availableOn).toBe('2030-01-10');expect(push.mock.calls.at(-1)[0].params.availableTime).toBeUndefined();
});
it('ignores legacy AI route parameters instead of restoring conversations or drafts',async()=>{
 mockRouteParams={aiConversationId:'old',pricingSelection:'old',starts_at:'old',q:'Plumbing'};await renderScreen();expect(searchBox().props.value).toBe('Plumbing');await pressSearch();expect(push.mock.calls.at(-1)[0].params).toEqual({q:'Plumbing',page:'1',currency:regionCurrency()});
});

it('allows clearing the optional date without submitting a date filter',async()=>{
 mockRouteParams={availableOn:'2030-01-09'};await renderScreen();
 expect(screen.getByText('Optional')).toBeTruthy();
 await fireEvent.press(screen.getByRole('button',{name:'Clear date'}));
 expect(screen.getByText('Any date')).toBeTruthy();await pressSearch();
 expect(push.mock.calls.at(-1)[0].params.availableOn).toBeUndefined();
});
