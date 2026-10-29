import { expect, it } from 'vitest';
import { ordinarySearchParams, searchQueryFromParams } from './plainSearch';
import { regionCurrency } from './currencies';
it('retains the existing ordinary query fields and strips all unknown/AI state',()=>{
 const params=ordinarySearchParams(new URLSearchParams('q=Plumbing&categoryId=c&location=Sydney&lat=-33&lng=151&radiusKm=20&minPrice=100&maxPrice=200&minRating=4&availableOn=2030-01-10&availableTime=09%3A00&sort=distance_asc&page=3&limit=10&aiConversationId=old&starts_at=old&timezone=UTC'));
 expect(Object.fromEntries(params)).toEqual({q:'Plumbing',categoryId:'c',lat:'-33',lng:'151',radiusKm:'20',minPrice:'100',maxPrice:'200',currency:regionCurrency(),minRating:'4',availableOn:'2030-01-10',availableTime:'09:00',sort:'distance_asc',page:'3',limit:'10',location:'Sydney'});
});
it.each(['lat=91&lng=151','lat=-33&lng=181','lat=-33','lat=&lng=151','lat=NaN&lng=151'])('rejects invalid coordinate pairs and their dependent filters: %s',coordinates=>{
 const params=ordinarySearchParams(new URLSearchParams(`${coordinates}&radiusKm=10&sort=distance_asc&location=old`));
 for(const key of ['lat','lng','radiusKm','location','sort'])expect(params.has(key)).toBe(false);
});
it.each(['availableOn=2030-02-30','availableOn=garbage','availableTime=25%3A00'])('does not send invalid dates or time without a valid date: %s',value=>{
 const query=searchQueryFromParams(new URLSearchParams(value));expect(query.availableOn).toBeUndefined();expect(query.availableTime).toBeUndefined();
});
it('validates prices, rating, page, limit and allowed sort values',()=>{
 expect(Object.fromEntries(ordinarySearchParams(new URLSearchParams('minPrice=-1&maxPrice=1.5&minRating=8&page=0&limit=101&sort=ai_best_match')))).toEqual({currency:regionCurrency()});
 expect(searchQueryFromParams(new URLSearchParams('minPrice=200&maxPrice=100')).maxPrice).toBeUndefined();
});
it('removes the time when date is cleared and the radius when the coordinates are cleared',()=>{
 expect(Object.fromEntries(ordinarySearchParams(new URLSearchParams('availableOn=&availableTime=09%3A00&radiusKm=20')))).toEqual({currency:regionCurrency()});
});

it('preserves develop currency parsing and regional fallback through ordinary-search URLs', () => {
 expect(searchQueryFromParams(new URLSearchParams('currency=aud')).currency).toBe('AUD');
 expect(searchQueryFromParams(new URLSearchParams('currency=XYZ')).currency).toBe(regionCurrency());
 expect(searchQueryFromParams(new URLSearchParams()).currency).toBe(regionCurrency());
 expect(ordinarySearchParams(new URLSearchParams('q=cleaning&currency=usd&aiConversationId=old')).get('currency')).toBe('USD');
});
