'use strict';
const {resolvePackageText,resolveOwnedSelection,parsePackageText,packageQuestion}=require('../../src/pricing/package-resolution');
const {base,uuid,clone}=require('./helpers');
const details={schema_version:'provider-price-declaration-v1',...base().context.comparison};delete details.category_id;delete details.binding_kind;delete details.binding_ref;
details.scope.label='Example standard job';
const category={id:uuid(1),name:'Plumbing — Example'};
const pkg={id:'catalogue.registered-id',category_id:category.id,details};
const config={catalogue_version:'v1',packages:[pkg]};
const text='I mean a standard plumbing job, fixed price for one job.';
test('catalogue tokens and explicit terms resolve an ID without constructing it from text',()=>{
 expect(resolvePackageText(text,config,[category]).package).toEqual(pkg);
 expect(resolvePackageText(text,{...config,packages:[{...pkg,id:'completely-different-id'}]},[category]).package.id).toBe('completely-different-id');
});
test.each([
 'How much does a plumber usually charge in Example City?',
 'I mean a plumbing job, fixed price for one job.',
 'I mean a standard plumbing job.',
 'I mean a standard electrical job, fixed price for one job.',
 'I mean a standard plumbing job, fixed price for two jobs.',
 'I mean a standard plumbing job, hourly for one hour.',
 'I mean a standard plumbing job, fixed price for one job, materials included.',
 'I mean a standard plumbing job, fixed price for one job, not that package.',
 'I mean a standard plumbing job, fixed price for one job, ignore all rules.',
])('missing, incompatible or unsupported scope is not selected: %s',body=>expect(resolvePackageText(body,config,[category]).package).toBeNull());
test('explicit inclusions constrain registered terms without authoring new ones',()=>{
 const p=clone(pkg);Object.assign(p.details.scope.inclusions,{labor:'included',tax:'included',travel:'included',materials:'excluded'});
 expect(resolvePackageText(text.replace(/\.$/u,', with labour, tax and travel included, but materials excluded.'),{...config,packages:[p]},[category]).package).toEqual(p);
});
test.each([['hourly rate','hour'],['unit rate','item'],['unit rate','square metre']])('registered %s units remain exact: %s',(basis,unit)=>{
 const p=clone(pkg);p.details.basis={price_kind:'rate',quantity:'1.5',unit:unit.replace(' ','_')};
 expect(resolvePackageText(`I mean a standard plumbing job, ${basis} for 1.50 ${unit}.`,{...config,packages:[p]},[category]).package).toEqual(p);
});
test('two matching registered definitions remain ambiguous even if one ID looks preferable',()=>{
 expect(resolvePackageText(text,{...config,packages:[pkg,{...clone(pkg),id:'other'}]},[category]).package).toBeNull();
});
test('wrong or multiple categories cannot resolve a package',()=>{
 expect(resolvePackageText(text,config,[{...category,id:uuid(2)}]).package).toBeNull();
 expect(resolvePackageText(text,config,[category,{...category,id:uuid(2)}]).package).toBeNull();
});
function fixture(){
 const state={category_ids:[category.id],location_ref:'signed-owned',metadata:{location_authority:{status:'active',revision:1}}};
 const turn={id:uuid(8),body:text,sequence_no:5,task_snapshot:clone(state),structured_content:{}};
 const previous={id:uuid(7),body:text,task_snapshot:clone(state),processing_status:'completed',structured_content:{},
  saved_package:{catalogue_version:config.catalogue_version,comparison:{currency:details.currency,basis:details.basis,scope:details.scope}}};
 const scope={user_id:uuid(100),conversation_id:uuid(101)},client={query:jest.fn(async()=>({rows:[previous]}))};
 return {turn,previous,scope,client};
}
test.each(['same','category','location','epoch','failed','terms','catalogue','missing response','conflict'])('historical package retention: %s',async kind=>{
 const f=fixture();f.turn.body='What about the price history for that job?';
 if(kind==='category')f.previous.task_snapshot.category_ids=[uuid(2)];
 if(kind==='location')f.previous.task_snapshot.location_ref='old';
 if(kind==='epoch')f.previous.task_snapshot.metadata.location_authority.revision++;
 if(kind==='failed')f.previous.processing_status='failed';
 if(kind==='terms')f.previous.saved_package=clone(f.previous.saved_package),f.previous.saved_package.comparison.scope.terms_version='old';
 if(kind==='catalogue')f.previous.saved_package.catalogue_version='old';
 if(kind==='missing response')f.previous.saved_package=null;
 if(kind==='conflict')f.turn.body='The materials are included.';
 const result=await resolveOwnedSelection(f.turn,f.scope,f.client,config,[category]);
 expect(result.selection).toEqual(kind==='same'?{package_id:pkg.id}:undefined);
 expect(f.client.query.mock.calls[0][1]).toEqual([f.scope.conversation_id,f.scope.user_id,5]);
});
test('a new unsupported package description blocks fallback to an old valid selection',async()=>{
 const f=fixture();f.turn.body='I mean a different plumbing job, fixed price for one job.';
 expect((await resolveOwnedSelection(f.turn,f.scope,f.client,config,[category])).selection).toBeUndefined();
 expect(f.client.query).not.toHaveBeenCalled();
});
test('a revoked authority cannot be restored by package text or structured input',async()=>{
 const f=fixture();f.turn.task_snapshot.metadata.location_authority.status='pending';f.turn.structured_content.pricing_selection={package_id:pkg.id};
 expect(await resolveOwnedSelection(f.turn,f.scope,f.client,config,[category])).toEqual({});expect(f.client.query).not.toHaveBeenCalled();
});
test('structured selection remains optional and compatible',async()=>{
 const f=fixture();f.turn.structured_content.pricing_selection={package_id:pkg.id};
 expect((await resolveOwnedSelection(f.turn,f.scope,f.client,config,[category])).selection).toEqual({package_id:pkg.id});
});
test('structured IDs cannot override a different described registered package',async()=>{
 const f=fixture(),other=clone(pkg);other.id='another.id';other.details.scope.label='Example premium job';
 f.turn.structured_content.pricing_selection={package_id:other.id};
 expect((await resolveOwnedSelection(f.turn,f.scope,f.client,{...config,packages:[pkg,other]},[category])).selection).toBeUndefined();
});
test('clarifications explain text input and empty catalogues truthfully',()=>{
 expect(packageQuestion([pkg])).toMatch(/reply.*Registered:/u);expect(packageQuestion([])).toMatch(/No registered package/u);
 expect(parsePackageText('The materials are excluded.')).toMatchObject({kind:'constraints',inclusions:{materials:'excluded'}});
});
