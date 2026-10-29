import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SearchPage } from './SearchPage';
import { categoriesApi } from '../api/categories';
import i18n from '../i18n';

vi.mock('../api/categories', () => ({ categoriesApi: { list: vi.fn() } }));
vi.mock('../components/search/LocationAutocomplete', () => ({ LocationAutocomplete: ({value, onChange}: any) => <div><button type="button" onClick={() => onChange({label:'Sydney',latitude:-33.86,longitude:151.2})}>Pick Sydney</button><button type="button" onClick={() => onChange(null)}>Edit location text</button><span>{value?.label}</span></div> }));
// These shared modules must never mount or submit from ordinary Search.
vi.mock('../hooks/useAiConversation', () => ({useAiConversation: () => { throw new Error('Search mounted AI'); }}));
vi.mock('../hooks/usePricingCapability', () => ({usePricingCapability: () => { throw new Error('Search requested AI pricing'); }}));
const category = {id:'cleaning-id',slug:'cleaning',name:'Cleaning',isActive:true,parentId:null};
function Navigation() { const location=useLocation(); const navigate=useNavigate(); return <><output data-testid="path">{location.pathname}{location.search}</output><button onClick={()=>navigate(-1)}>Browser back</button><button onClick={()=>navigate(1)}>Browser forward</button></>; }
function show(url='/customer/search') { return render(<MemoryRouter initialEntries={[url]}><Routes><Route path="/customer/search" element={<SearchPage/>}/><Route path="/customer/search/results" element={<h1>Ordinary results</h1>}/></Routes><Navigation/></MemoryRouter>); }
const search = () => fireEvent.click(screen.getByRole('button',{name:'Search'}));
const submitted = () => new URLSearchParams(screen.getByTestId('path').textContent!.split('?')[1]);
beforeEach(()=>{ vi.mocked(categoriesApi.list).mockResolvedValue({categories:[category],pagination:{page:1,limit:100,total:1,totalPages:1}}); });
afterEach(async()=>{cleanup();vi.restoreAllMocks();await i18n.changeLanguage('en');});
it('submits a keyword to the separate results page without mounting AI', async()=>{
 show(); fireEvent.change(screen.getByLabelText('Search services or providers'),{target:{value:'House cleaning'}}); search();
 expect(screen.getByRole('heading',{name:'Ordinary results'})).toBeInTheDocument(); expect(submitted().get('q')).toBe('House cleaning'); expect(submitted().get('page')).toBe('1');
});
it('allows unfiltered browsing and whitespace-only queries',()=>{show();fireEvent.change(screen.getByLabelText('Search services or providers'),{target:{value:'   '}});search();expect(submitted().has('q')).toBe(false);expect(submitted().get('page')).toBe('1');});
it('allows location-only search and sends its selected coordinates and radius',()=>{
 show(); fireEvent.click(screen.getByRole('button',{name:'Pick Sydney'})); fireEvent.change(screen.getByRole('combobox'),{target:{value:'20'}}); search();
 expect(Object.fromEntries(submitted())).toMatchObject({location:'Sydney',lat:'-33.86',lng:'151.2',radiusKm:'20'}); expect(submitted().has('q')).toBe(false);
});
it('does not keep old coordinates, radius or distance sort after editing a location',()=>{
 show('/customer/search?location=Sydney&lat=-33.86&lng=151.2&radiusKm=50&sort=distance_asc'); fireEvent.click(screen.getByRole('button',{name:'Edit location text'}));search();
 for(const key of ['location','lat','lng','radiusKm','sort']) expect(submitted().has(key)).toBe(false);
});
it('category-only search carries the current location, schedule and other filters',async()=>{
 show('/customer/search?location=Sydney&lat=-33.86&lng=151.2&availableOn=2030-01-10&availableTime=09%3A00&minRating=4&page=8');
 await waitFor(()=>expect(categoriesApi.list).toHaveBeenCalled());
 fireEvent.click(screen.getByRole('button',{name:/Homes, offices/}));
 expect(Object.fromEntries(submitted())).toMatchObject({categoryId:'cleaning-id',location:'Sydney',availableOn:'2030-01-10',minRating:'4',page:'1'}); expect(submitted().has('q')).toBe(false);
});
it('offers only a date and removes an old time from the home URL and submission',()=>{
 show('/customer/search?availableOn=2030-01-09&availableTime=14%3A00');expect(screen.queryByLabelText('Time of day')).not.toBeInTheDocument();expect(screen.getByTestId('path')).not.toHaveTextContent('availableTime');fireEvent.change(screen.getByLabelText('Specific date'),{target:{value:'2030-01-10'}});search();
 expect(submitted().get('availableOn')).toBe('2030-01-10');expect(submitted().has('availableTime')).toBe(false);for(const key of ['starts_at','ends_at','timezone'])expect(submitted().has(key)).toBe(false);
});
it('removes AI URL parameters without losing ordinary conditions',()=>{
 show('/customer/search?aiConversationId=old&pricingContext=old&q=Plumbing&minPrice=100&availableOn=2030-01-10');
 expect(screen.getByLabelText('Search services or providers')).toHaveValue('Plumbing');expect(screen.getByTestId('path')).not.toHaveTextContent('aiConversationId');search();expect(submitted().get('minPrice')).toBe('100');
});
it('browser back and forward restore the submitted home form and results URL',()=>{
 show();fireEvent.change(screen.getByLabelText('Search services or providers'),{target:{value:'Electrician'}});fireEvent.click(screen.getByRole('button',{name:'Pick Sydney'}));search();
 fireEvent.click(screen.getByRole('button',{name:'Browser back'}));expect(screen.getByLabelText('Search services or providers')).toHaveValue('Electrician');expect(screen.getByText('Sydney')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Browser forward'}));expect(submitted().get('q')).toBe('Electrician');
});
it('suggestions only fill a keyword and preserve a typed query across language changes',async()=>{
 show();fireEvent.click(screen.getByRole('button',{name:/House cleaning/}));expect(screen.getByLabelText('Search services or providers')).toHaveValue('House cleaning');
 await act(()=>i18n.changeLanguage('tr'));expect(screen.getByRole('textbox')).toHaveValue('House cleaning');expect(screen.getByRole('button',{name:'Ara'})).toBeEnabled();
});
it('keeps the original hero and category layout without AI conversation controls',()=>{show();expect(screen.getByRole('heading',{name:'Find the right service for the job.'})).toHaveAttribute('id','search-title');expect(document.querySelector('.search-hero')).toBeInTheDocument();expect(document.querySelector('.search-category-grid')).toBeInTheDocument();expect(screen.queryByText(/AI V3|Send reply|Manual browsing|saved service details/i)).toBeNull();});
