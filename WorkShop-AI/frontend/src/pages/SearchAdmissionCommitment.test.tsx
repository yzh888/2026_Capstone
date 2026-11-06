// Search no longer has admission receipts. These integration cases keep its old entry points isolated from AI.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SearchPage } from './SearchPage';
import { SearchResultsPage } from './SearchResultsPage';
import { clearApiCache, configureTokenStore } from '../api/client';
import { clearComparisonSession } from '../utils/searchComparison';
const fetchMock=vi.fn<typeof fetch>();
beforeEach(()=>{
 clearApiCache();clearComparisonSession();fetchMock.mockReset();
 configureTokenStore({getAccessToken:()=> 'test-only',getRefreshToken:()=>null,setSession:vi.fn(),clear:vi.fn()});
 fetchMock.mockImplementation(async(url,init)=>{
  if(init?.method && init.method!=='GET')throw new Error('Ordinary Search attempted a write');
  const path=String(url);
  const response=path.includes('/categories')?{categories:[]}:path.includes('/locations')?{locations:[]}:path.includes('/search')?{results:[],pagination:{page:1,limit:20,total:0,totalPages:0}}:null;
  if(!response)throw new Error('Unexpected Search endpoint '+path);
  return new Response(JSON.stringify(response),{status:200});
 });vi.stubGlobal('fetch',fetchMock);
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();clearApiCache();});
it.each(['','&location=Sydney&lat=-33.86&lng=151.2&radiusKm=20'])('never calls guide, preview, recommendations, V3 or pricing with ordinary filters %s',async extra=>{
 render(<MemoryRouter initialEntries={[`/customer/search/results?q=House%20cleaning${extra}`]}><SearchResultsPage/></MemoryRouter>);
 await screen.findByRole('heading',{name:'No services found'});
 const urls=fetchMock.mock.calls.map(([url])=>String(url));
 expect(urls.some(url=>url.includes('/search?'))).toBe(true);
 expect(urls.every(url=>/\/(search\?|categories|locations)/.test(url))).toBe(true);
 expect(urls.some(url=>/guide|preview|recommend|ai-v3|pricing/.test(url))).toBe(false);
});
it.each(['aiConversationId=legacy','starts_at=2030-01-01&ends_at=old&timezone=UTC','pricingSelection=old&locationDirty=true'])('old AI route/state %s cannot resume a conversation',async legacy=>{
 render(<MemoryRouter initialEntries={[{pathname:'/customer/search',search:`?${legacy}&q=Plumbing&availableOn=2030-01-10&currency=USD`,state:{assistantDraft:'AI-only draft',pricingSelection:{quote_id:'old'},inputReceipts:{location:'old'}}}]}><Routes><Route path="/customer/search" element={<SearchPage/>}/><Route path="/customer/search/results" element={<SearchResultsPage/>}/></Routes></MemoryRouter>);
 expect(screen.getByLabelText('Search services or providers')).toHaveValue('Plumbing');
 fireEvent.click(screen.getByRole('button',{name:'Search'}));
 await screen.findByRole('heading',{name:'No services found'});
 const request=fetchMock.mock.calls.find(([url])=>String(url).includes('/search?'))!;
 const params=new URL(String(request[0]),'http://localhost').searchParams;
 expect(Object.fromEntries(params)).toEqual({
   q: 'Plumbing',
   availableOn: '2030-01-10',
   currency: 'USD',
   page: '1',
 });
 expect(fetchMock.mock.calls.every(([url])=>!/ai-v3|guide|preview|recommend|pricing/.test(String(url)))).toBe(true);
 await waitFor(()=>expect(fetchMock.mock.calls.filter(([url])=>String(url).includes('/search?'))).toHaveLength(1));
});
