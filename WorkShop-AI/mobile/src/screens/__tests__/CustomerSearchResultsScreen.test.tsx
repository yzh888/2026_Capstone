import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import { router } from 'expo-router';
import CustomerSearchResultsScreen from '../CustomerSearchResultsScreen';
import { searchApi } from '@/src/api/search';
import { clearComparisonSession } from '@/src/utils/searchComparison';
import i18n from '@/src/i18n';
import type { SearchResponse } from '@/src/types/search';
let mockParams: Record<string,string | undefined> = {};
jest.mock('expo-secure-store',()=>({getItemAsync:jest.fn(),setItemAsync:jest.fn(),deleteItemAsync:jest.fn()}));
jest.mock('@expo/vector-icons/MaterialIcons',()=>()=>null);
jest.mock('react-native-safe-area-context',()=>jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/bottom-tabs',()=>({useBottomTabBarHeight:()=>80}));
jest.mock('expo-router',()=>({router:{replace:jest.fn(),push:jest.fn(),navigate:jest.fn()},useLocalSearchParams:()=>mockParams}));
jest.mock('@/src/components/search/SearchFiltersModal',()=>({SearchFiltersModal:()=>null}));
jest.mock('@/src/api/search',()=>({searchApi:{categories:jest.fn(async()=>({categories:[]})),search:jest.fn(),recommend:jest.fn(()=>{throw new Error('Search called AI');})}}));
function result(title:string,page=1):SearchResponse {return {results:[{serviceId:title,title,businessName:'Business',description:'Listing',providerId:'provider',categoryId:'c',categoryName:'Cleaning',priceMinor:100,currency:'AUD',ratingAverage:4,ratingCount:3,verificationStatus:'verified',distanceKm:2,createdAt:''}],pagination:{page,total:20,totalPages:2,limit:10}};}
const tree=()=> <I18nextProvider i18n={i18n}><CustomerSearchResultsScreen/></I18nextProvider>;
beforeEach(async()=>{clearComparisonSession();jest.clearAllMocks();mockParams={};await i18n.changeLanguage('en');(searchApi.search as jest.Mock).mockResolvedValue(result('Fresh'));});
it.each([{}, {q:'House cleaning'}, {q:'House cleaning',location:'Sydney',lat:'-33',lng:'151',radiusKm:'20',aiConversationId:'legacy',starts_at:'old'}])('calls the ordinary search exactly once, never AI (%j)',async params=>{
 mockParams=params;await render(tree());expect(await screen.findByText('Fresh')).toBeTruthy();expect(searchApi.search).toHaveBeenCalledTimes(1);expect((searchApi as unknown as { recommend: jest.Mock }).recommend).not.toHaveBeenCalled();expect((searchApi.search as jest.Mock).mock.calls[0][0]).not.toHaveProperty('aiConversationId');
});
it('preserves location/filter conditions through sort and pagination while resetting condition changes to page one',async()=>{
 mockParams={q:'Cleaning',categoryId:'c',location:'Sydney',lat:'-33',lng:'151',radiusKm:'20',minRating:'4',page:'2'};await render(tree());
 await fireEvent.press(screen.getByText('Price ↑'));expect(router.replace).toHaveBeenLastCalledWith({pathname:'/search-results',params:expect.objectContaining({...mockParams,sort:'price_asc',page:'1'})});
 await fireEvent.press(screen.getByText('Next'));expect(router.replace).toHaveBeenLastCalledWith({pathname:'/search-results',params:expect.objectContaining({lat:'-33',lng:'151',radiusKm:'20',page:'2'})});
});
it('does not let a late old request replace the new condition results or append duplicates',async()=>{
 let finish!:(response:SearchResponse)=>void;(searchApi.search as jest.Mock).mockReturnValueOnce(new Promise(resolve=>{finish=resolve;})).mockResolvedValue(result('New'));
 mockParams={q:'old'};const view=await render(tree());mockParams={q:'new'};await view.rerender(tree());await screen.findByText('New');await act(async()=>{finish(result('Old'));});expect(screen.queryByText('Old')).toBeNull();expect(screen.getAllByText('New')).toHaveLength(1);
});
it('ignores a late pull-to-refresh after the conditions change',async()=>{
 const view=await render(tree());await screen.findByText('Fresh');let finish!:(response:SearchResponse)=>void;
 (searchApi.search as jest.Mock).mockReturnValueOnce(new Promise(resolve=>{finish=resolve;})).mockResolvedValue(result('Changed'));
 let pending!:Promise<void>;await act(async()=>{pending=screen.getByTestId('search-results-list').props.onRefresh();});
 mockParams={q:'changed'};await view.rerender(tree());await screen.findByText('Changed');await act(async()=>{finish(result('Late refresh'));await pending;});expect(screen.queryByText('Late refresh')).toBeNull();
});
it('retries an ordinary error and renders the normal empty state',async()=>{
 (searchApi.search as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({results:[],pagination:{page:1,total:0,totalPages:0,limit:20}});
 await render(tree());await screen.findByText('Unable to load results. Please try again.');await fireEvent.press(screen.getByText('Retry'));expect(await screen.findByText('No services found')).toBeTruthy();expect(searchApi.search).toHaveBeenCalledTimes(2);
});
it('returns all ordinary conditions to Search Home and opens details with the correct IDs',async()=>{
 mockParams={q:'Cleaning',location:'Sydney',lat:'-33',lng:'151',radiusKm:'20',availableOn:'2030-01-10',availableTime:'09:00',sort:'price_asc',page:'2'};await render(tree());
 await fireEvent.press(screen.getByLabelText('View Fresh by Business'));const detailRoute=(router.push as jest.Mock).mock.calls.at(-1)?.[0];expect(detailRoute).toEqual({pathname:'/provider-service',params:expect.objectContaining({providerId:'provider',serviceId:'Fresh',fromSearchResults:'1'})});expect(JSON.parse(detailRoute.params.searchReturnParams)).toEqual(expect.objectContaining(mockParams));
 await fireEvent.press(screen.getByLabelText('Back to search'));expect(router.navigate).toHaveBeenLastCalledWith({pathname:'/search',params:expect.objectContaining(mockParams)});
});
