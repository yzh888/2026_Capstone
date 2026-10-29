import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SearchResultsPage } from './SearchResultsPage';
import { SearchPage } from './SearchPage';
import { regionCurrency } from '../utils/currencies';
import { searchApi } from '../api/search';
import { clearComparisonSession, cacheSearchResponse } from '../utils/searchComparison';
import type { SearchResponse, SearchResult } from '../types/api';
vi.mock('../api/categories',()=>({categoriesApi:{list:vi.fn(async()=>({categories:[]}))}}));
vi.mock('../api/locations',()=>({locationsApi:{list:vi.fn(async()=>({locations:[]}))}}));
vi.mock('../api/search',()=>({searchApi:{search:vi.fn()}}));
vi.mock('../api/recommendations',()=>({recommendationApi:{guide:()=>{throw new Error('AI forbidden');},preview:()=>{throw new Error('AI forbidden');},recommend:()=>{throw new Error('AI forbidden');}}}));
vi.mock('../components/search/LocationAutocomplete',()=>({LocationAutocomplete:({onChange,value}:any)=><><span>{value?.label}</span><button onClick={()=>onChange(null)}>Invalidate selected location</button></>}));
function result(id:string):SearchResult{return {serviceId:id,providerId:id,title:id,businessName:'Business',description:'Listing',priceMinor:100,currency:'AUD',categoryId:'c',categoryName:'Cleaning',ratingCount:0,ratingAverage:0,verificationStatus:'verified',distanceKm:null,createdAt:''};}
function response(id:string,page=1):SearchResponse{return {results:[result(id)],pagination:{page,limit:10,total:20,totalPages:2}};}
function Navigation(){const location=useLocation();const navigate=useNavigate();return <><output data-testid="url">{location.search}</output><button onClick={()=>navigate(-1)}>Back</button></>;}
function show(query=''){render(<MemoryRouter initialEntries={[`/customer/search/results?${query}`]}><Routes><Route path="/customer/search/results" element={<SearchResultsPage/>}/><Route path="/customer/search" element={<SearchPage/>}/></Routes><Navigation/></MemoryRouter>);}
beforeEach(()=>{clearComparisonSession();vi.mocked(searchApi.search).mockReset().mockResolvedValue(response('Fresh'));vi.spyOn(window,'scrollTo').mockImplementation(()=>{});Element.prototype.scrollIntoView=vi.fn();});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it('retains location and filters through sort, pagination, keyword changes and return home',async()=>{
 show('q=Plumbing&categoryId=c&location=Sydney&lat=-33&lng=151&radiusKm=20&minRating=4&page=2');await screen.findByRole('heading',{name:'Fresh'});
 fireEvent.change(screen.getByLabelText('Sort by'),{target:{value:'price_asc'}});
 await waitFor(()=>expect(searchApi.search).toHaveBeenLastCalledWith(expect.objectContaining({q:'Plumbing',categoryId:'c',lat:-33,lng:151,radiusKm:20,minRating:4,sort:'price_asc',page:1}),expect.any(AbortSignal)));
 fireEvent.click(screen.getByRole('button',{name:'Next →'}));
 await waitFor(()=>expect(searchApi.search).toHaveBeenLastCalledWith(expect.objectContaining({page:2,lat:-33,lng:151,radiusKm:20}),expect.any(AbortSignal)));
 fireEvent.change(screen.getByLabelText('Search services or providers'),{target:{value:'   '}});fireEvent.click(screen.getByRole('button',{name:'Search'}));
 await waitFor(()=>expect(searchApi.search).toHaveBeenLastCalledWith(expect.objectContaining({q:undefined,categoryId:'c',lat:-33,lng:151,page:1}),expect.any(AbortSignal)));
 fireEvent.click(screen.getByRole('link',{name:'← Search Home'}));expect(screen.getByLabelText('Search services or providers')).toHaveValue('');expect(screen.getByText('Sydney')).toBeInTheDocument();
});
it('invalidating selected location clears coordinates, radius and distance sort together',async()=>{
 show('q=Cleaning&location=Sydney&lat=-33&lng=151&radiusKm=20&sort=distance_asc&page=2');await screen.findByRole('heading',{name:'Fresh'});
 fireEvent.click(screen.getByRole('button',{name:'Invalidate selected location'}));
 await waitFor(()=>expect(searchApi.search).toHaveBeenLastCalledWith(expect.objectContaining({lat:undefined,lng:undefined,radiusKm:undefined,sort:undefined,page:1}),expect.any(AbortSignal)));
 expect(screen.getByTestId('url')).not.toHaveTextContent('lat=');
});
it('ignores a late old search even when the request implementation does not honor abort',async()=>{
 let finish!:(value:SearchResponse)=>void;
 vi.mocked(searchApi.search).mockReturnValueOnce(new Promise(resolve=>{finish=resolve;})).mockResolvedValue(response('New result'));
 show('q=old');fireEvent.change(screen.getByLabelText('Search services or providers'),{target:{value:'new'}});fireEvent.click(screen.getByRole('button',{name:'Search'}));
 await screen.findByRole('heading',{name:'New result'});await act(async()=>{finish(response('Old result'));});expect(screen.queryByRole('heading',{name:'Old result'})).toBeNull();
});
it('ordinary errors offer a working retry and empty results preserve the home URL',async()=>{
 vi.mocked(searchApi.search).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({results:[],pagination:{page:1,limit:20,total:0,totalPages:0}});
 show('q=Cleaning');await screen.findByRole('alert');fireEvent.click(screen.getByRole('button',{name:'Retry'}));await screen.findByRole('heading',{name:'No services found'});
 expect(screen.getByRole('link',{name:'Back to Search Home'})).toHaveAttribute('href',`/customer/search?q=Cleaning&currency=${regionCurrency()}`);expect(searchApi.search).toHaveBeenCalledTimes(2);
});
it('does not restore an old AI response from the search cache',async()=>{
 cacheSearchResponse('q=Cleaning',{...response('AI cached'),recommendationMethod:'ai_v2'} as SearchResponse);
 show('q=Cleaning');await screen.findByRole('heading',{name:'Fresh'});expect(screen.queryByRole('heading',{name:'AI cached'})).toBeNull();expect(searchApi.search).toHaveBeenCalledTimes(1);
});
