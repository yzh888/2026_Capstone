import { useTranslation } from 'react-i18next';
import type { PricingResponse } from '../../types/aiV3';

export function PricingAnalysisView({response,active,onPackage}:{response:PricingResponse;active:boolean;onPackage?:(id:string)=>void}) {
 const { t, i18n } = useTranslation();
 const p=response.pricing,an=response.analytics,q=response.quotation;
 const comparison=q?.comparison??q;
 const context=p.context as {categories:{label:string}[];geography:{city:string|null;district:string|null}|null;
  comparison:{currency:{code:string;fraction_digits:number};basis:{price_kind:string;quantity:string;unit:string};scope:{label:string;inclusions:Record<string,string>}}|null};
 const freshness=p.freshness as {oldest_price_verified_at:string|null;newest_price_verified_at:string|null};
 const count=p.accounting as {independent_provider_count:number|null};
 const currency=context.comparison?.currency;
 const text=(key:string,fallback:string)=>t(key as never,{defaultValue:fallback}) as string;
 const value=(code:string)=>text(`assistant.pricing.values.${code}`,code.replaceAll('_',' '));
 const money=(minor:string)=>currency?`${currency.code} ${(BigInt(minor)/10n**BigInt(currency.fraction_digits)).toString()}${currency.fraction_digits?'.'+(BigInt(minor)%10n**BigInt(currency.fraction_digits)).toString().padStart(currency.fraction_digits,'0'):''}`:t('assistant.pricing.minorUnits',{amount:minor});
 const stale=Date.parse(p.expires_at)<=Date.now();
 return <section aria-label={t('assistant.pricing.referenceLabel')}>
  <strong>{p.limitations.some(l=>l.code==='SYNTHETIC_DEMONSTRATION_ONLY')?t('assistant.pricing.syntheticReference'):t('assistant.pricing.listedReference')}</strong>
  <p>{response.message}</p>
  <p>{p.outcome==='ok'?t('assistant.pricing.balanced'):t('assistant.pricing.noReference')}</p>
  {stale&&<p role="status">{t('assistant.pricing.expired')}</p>}
  {context.comparison&&<dl>
   <dt>{t('assistant.pricing.package')}</dt><dd>{context.comparison.scope.label}; {context.comparison.basis.quantity} {value(context.comparison.basis.unit)}; {value(context.comparison.basis.price_kind)}; {context.comparison.currency.code}</dd>
   <dt>{t('assistant.pricing.inclusions')}</dt><dd>{Object.entries(context.comparison.scope.inclusions).map(([k,v])=>value(k)+': '+value(v)).join('; ')}</dd>
   <dt>{t('assistant.pricing.categoryLocation')}</dt><dd>{context.categories.map(c=>c.label).join(', ')} — {[context.geography?.city,context.geography?.district].filter(Boolean).join(', ')}</dd>
   <dt>{t('assistant.pricing.contributions')}</dt><dd>{count.independent_provider_count??t('assistant.pricing.unavailable')}</dd>
  </dl>}
  {response.source&&<p>{t('assistant.pricing.sourceSummary',{sources:response.source.admitted_classes.map(value).join(', '),version:response.source.catalogue_version})}</p>}
  {response.provider_price?.status==='available'&&<p>{t('assistant.pricing.providerPrice',{amount:money(response.provider_price.amount_minor),source:value(response.provider_price.source_class),date:response.provider_price.confirmed_at})}</p>}
  {response.provider_price?.status==='unavailable'&&<p>{t('assistant.pricing.providerUnavailable')}</p>}
  <p>{t('assistant.pricing.confirmationDates',{oldest:freshness.oldest_price_verified_at??t('assistant.pricing.unavailable'),newest:freshness.newest_price_verified_at??t('assistant.pricing.unavailable')})}</p>
  {comparison?.status==='compared'&&<p>{q?.message}</p>}
  {comparison?.status==='cannot_compare'&&<p>{t('assistant.pricing.cannotCompare',{reason:value(comparison.reason??'').toLowerCase()})}</p>}
  {response.scope_choice?.status==='required'&&<section aria-label={t('assistant.pricing.choosePackage')}>
   <p>{response.scope_choice.options.length ? response.scope_choice.question : t('assistant.pricing.noPackage')}</p>
   {response.scope_choice.options.map(o=><button type="button" key={o.id} disabled={!active||!onPackage} onClick={()=>onPackage?.(o.id)}>{o.label}</button>)}
  </section>}
  {an&&<>
   <section aria-label={t('assistant.pricing.historyLabel')}><h3>{t('assistant.pricing.historyTitle')}</h3>
    {an.history.status==='observed_changes'?<><p>{t('assistant.pricing.historyNotice')}</p>
     <ul>{an.history.periods.map(p=><li key={p.start}>{t('assistant.pricing.historyPeriod',{start:p.start,end:p.end,amount:money(p.median_minor),count:p.provider_count})}</li>)}</ul></>
     :<p>{t('assistant.pricing.noHistory')}</p>}
    <p>{an.time.message === 'Observed confirmation periods do not establish weekend, night, emergency or seasonal surcharges.' ? t('assistant.pricing.noSurcharges') : an.time.message} {t('assistant.pricing.periodTimezone',{timezone:an.time.timezone})}</p>
   </section>
   <section aria-label={t('assistant.pricing.demandLabel')}><h3>{t('assistant.pricing.demandTitle')}</h3>
    <p>{t('assistant.pricing.demandNotice')}</p>
    {an.demand.status==='observed'?<><p>{t('assistant.pricing.observedDays',{count:an.demand.buckets.length})}</p>
     <ul>{an.demand.buckets.map(b=><li key={b.start}>{t('assistant.pricing.demandPeriod',{start:b.start,end:b.end,count:b.count})}</li>)}</ul></>:<p>{t('assistant.pricing.noDemand',{reason:value(an.demand.status)})}</p>}
    {an.forecast.status==='forecast'?<p>{t('assistant.pricing.forecast',{start:an.forecast.start,count:an.forecast.predicted_count})}</p>
     :<p>{t('assistant.pricing.noForecast',{reason:value(an.forecast.status)})}</p>}
   </section>
  </>}
  <ul>{p.limitations.map(l=><li key={l.code}>{i18n.exists(`assistant.pricing.limitations.${l.code}`)?text(`assistant.pricing.limitations.${l.code}`,l.message):l.message}</li>)}</ul>
  <small>{t('assistant.pricing.computed',{date:p.computed_at})}</small>
 </section>;
}
