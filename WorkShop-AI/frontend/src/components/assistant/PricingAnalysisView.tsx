import type { PricingResponse } from '../../types/aiV3';

export function PricingAnalysisView({response,active,onPackage}:{response:PricingResponse;active:boolean;onPackage?:(id:string)=>void}) {
 const p=response.pricing,an=response.analytics,q=response.quotation;
 const comparison=q?.comparison??q;
 const context=p.context as {categories:{label:string}[];geography:{city:string|null;district:string|null}|null;
  comparison:{currency:{code:string;fraction_digits:number};basis:{price_kind:string;quantity:string;unit:string};scope:{label:string;inclusions:Record<string,string>}}|null};
 const freshness=p.freshness as {oldest_price_verified_at:string|null;newest_price_verified_at:string|null};
 const count=p.accounting as {independent_provider_count:number|null};
 const currency=context.comparison?.currency;
 const money=(minor:string)=>currency?`${currency.code} ${(BigInt(minor)/10n**BigInt(currency.fraction_digits)).toString()}${currency.fraction_digits?'.'+(BigInt(minor)%10n**BigInt(currency.fraction_digits)).toString().padStart(currency.fraction_digits,'0'):''}`:`${minor} minor units`;
 const stale=Date.parse(p.expires_at)<=Date.now();
 return <section aria-label="Provider-listed price reference">
  <strong>{p.limitations.some(l=>l.code==='SYNTHETIC_DEMONSTRATION_ONLY')?'Synthetic demonstration — not real market evidence':'Provider-listed reference — not a paid-job market average'}</strong>
  <p>{response.message}</p>
  <p>{p.outcome==='ok'?'Provider-balanced listing reference.':'No comparable numerical reference is available.'}</p>
  {stale&&<p role="status">This saved reference has expired. Send a new request to check current prices.</p>}
  {context.comparison&&<dl>
   <dt>Comparable package</dt><dd>{context.comparison.scope.label}; {context.comparison.basis.quantity} {context.comparison.basis.unit}; {context.comparison.basis.price_kind}; {context.comparison.currency.code}</dd>
   <dt>Inclusions</dt><dd>{Object.entries(context.comparison.scope.inclusions).map(([k,v])=>k+': '+v.replaceAll('_',' ')).join('; ')}</dd>
   <dt>Category and location</dt><dd>{context.categories.map(c=>c.label).join(', ')} — {[context.geography?.city,context.geography?.district].filter(Boolean).join(', ')}</dd>
   <dt>Provider contributions</dt><dd>{count.independent_provider_count??'Unavailable'}</dd>
  </dl>}
  {response.source&&<p>Admitted source classes: {response.source.admitted_classes.map(c=>c==='provider_declared'?'provider-declared':'independently reviewed').join(', ')}. Package catalogue: {response.source.catalogue_version}.</p>}
  {response.provider_price?.status==='available'&&<p>Selected provider listing: {money(response.provider_price.amount_minor)} for the comparable package above. Source: {response.provider_price.source_class==='provider_declared'?'provider-declared':'independently reviewed'}; confirmed {response.provider_price.confirmed_at}. This is a published listing price, not a paid-job price.</p>}
  {response.provider_price?.status==='unavailable'&&<p>The selected provider listing has no current comparable price with admitted provenance.</p>}
  <p>Provider confirmation dates: {freshness.oldest_price_verified_at??'Unavailable'} to {freshness.newest_price_verified_at??'Unavailable'}.</p>
  {comparison?.status==='compared'&&<p>{q?.message}</p>}
  {comparison?.status==='cannot_compare'&&<p>This quotation cannot be compared: {comparison.reason?.replaceAll('_',' ').toLowerCase()}.</p>}
  {response.scope_choice?.status==='required'&&<section aria-label="Choose comparable job package">
   <p>{response.scope_choice.options.length ? response.scope_choice.question : 'No selectable package was supplied for this service. Ask the provider to confirm the job scope, quantity and price inclusions, then request a new comparison.'}</p>
   {response.scope_choice.options.map(o=><button type="button" key={o.id} disabled={!active||!onPackage} onClick={()=>onPackage?.(o.id)}>{o.label}</button>)}
  </section>}
  {an&&<>
   <section aria-label="Historical listing observations"><h3>Observed price history</h3>
    {an.history.status==='observed_changes'?<><p>Observed provider-listing changes; this is not a market trend forecast.</p>
     <ul>{an.history.periods.map(p=><li key={p.start}>{p.start} to {p.end}: median {money(p.median_minor)} ({p.provider_count} provider profiles)</li>)}</ul></>
     :<p>No sufficiently comparable price history is available.</p>}
    <p>{an.time.message} Period timezone: {an.time.timezone}.</p>
   </section>
   <section aria-label="Submitted-request demand"><h3>Observed request demand</h3>
    <p>First submitted requests, including later cancellations; UTC daily buckets.</p>
    {an.demand.status==='observed'?<><p>{an.demand.buckets.length} complete observed days.</p>
     <ul>{an.demand.buckets.map(b=><li key={b.start}>{b.start} to {b.end}: {b.count} first submitted requests.</li>)}</ul></>:<p>Demand observations unavailable: {an.demand.status.replaceAll('_',' ')}.</p>}
    {an.forecast.status==='forecast'?<p>Baseline estimate for {an.forecast.start}: {an.forecast.predicted_count} submitted requests. Chronological testing on observed history does not establish real-world forecast accuracy. No price surcharge is inferred.</p>
     :<p>No numerical demand forecast: {an.forecast.status.replaceAll('_',' ')}.</p>}
   </section>
  </>}
  <ul>{p.limitations.map(l=><li key={l.code}>{l.message}</li>)}</ul>
  <small>Computed {p.computed_at}. Historical results are not current quotations.</small>
 </section>;
}
