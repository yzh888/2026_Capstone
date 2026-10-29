import { cleanSearchValues, queryFromSearchValues, routeSearchParams } from '../plainSearch';
it('keeps ordinary route fields and drops V3, pricing and AI sort parameters',()=>{
 expect(routeSearchParams({q:['Plumbing','old'],location:'Sydney',lat:'-33',lng:'151',radiusKm:'20',availableOn:'2030-01-10',availableTime:'09:00',page:'2',aiConversationId:'old',starts_at:'old',ends_at:'old',timezone:'UTC',sort:'ai_best_match'})).toEqual({q:'Plumbing',lat:'-33',lng:'151',radiusKm:'20',availableOn:'2030-01-10',availableTime:'09:00',page:'2',location:'Sydney'});
});
it.each([{lat:'91',lng:'151'},{lat:'-33',lng:'181'},{lat:'-33'},{lat:'',lng:'151'}])('clears invalid locations and dependent distance filters (%j)',location=>{
 expect(cleanSearchValues({...location,location:'old',radiusKm:'20',sort:'distance_asc'})).toEqual({});
});
it.each(['2030-02-30','2030-13-01','garbage'])('rejects invalid calendar dates (%s)',availableOn=>{
 const query=queryFromSearchValues({availableOn,availableTime:'09:00'});expect(query.availableOn).toBeUndefined();expect(query.availableTime).toBeUndefined();
});
it('validates existing price, rating, time, page and sort constraints',()=>{
 expect(cleanSearchValues({minPrice:'-1',maxPrice:'2.5',minRating:'8',page:'0',limit:'101',sort:'rank'})).toEqual({});
 expect(queryFromSearchValues({minPrice:'200',maxPrice:'100'}).maxPrice).toBeUndefined();
 expect(queryFromSearchValues({availableOn:'2030-01-10',availableTime:'25:00'}).availableTime).toBeUndefined();
});
