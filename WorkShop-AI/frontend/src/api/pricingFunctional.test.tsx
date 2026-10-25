import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { parsePublicResponse, parseConversationPage } from './aiV3Protocol';
import { syntheticExtendedPricingResponse as fixture } from '../test/pricingFunctionalFixture';
import { page, messages } from '../test/aiV3Fixtures';
import { PricingAnalysisView } from '../components/assistant/PricingAnalysisView';
afterEach(()=>{cleanup();vi.useRealTimers();});
it.each(['not_requested','cannot_compare'] as const)('reads saved %s quotations independently of JSON object key order',status=>{
 const r=structuredClone(fixture);
 r.quotation={message:null,comparison:status==='not_requested'?{status}:{status,reason:'QUOTE_NOT_CURRENT'},
   median_relation:null,interval_position:null,absolute_difference:null,percentage_difference:null};
 // PostgreSQL JSONB need not preserve the schema's insertion order.
 expect(parsePublicResponse(JSON.parse(JSON.stringify(r)))).toEqual(r);
 const malformed=structuredClone(r);malformed.quotation!.message='Ungrounded comparison';
 expect(()=>parsePublicResponse(malformed)).toThrow();
});
it('shows the actual selected provider price and its source classification',()=>{
 const r=structuredClone(fixture);
 r.provider_price={status:'available',service_id:'00000000-0000-4000-8000-000000000100',provider_id:'00000000-0000-4000-8000-000000000200',
  amount_minor:'11000',currency:{code:'TRY',fraction_digits:2,registry_version:'iso-4217-v1'},source_class:'provider_declared',
  confirmed_at:r.pricing.computed_at,claim:'current_provider_listing_not_paid_job_price'};
 const c=r.pricing.context as {comparison:{currency:{code:string;fraction_digits:number;registry_version:string}}};
 r.provider_price.currency=c.comparison.currency;
 expect(parsePublicResponse(r)).toEqual(r);
 render(<PricingAnalysisView response={r} active={false}/>);
 expect(screen.getByText(/Selected provider listing: TRY 110.00/)).toHaveTextContent(/provider-declared/);
});
it.each(['review_reference','provider_user_id','latitude'])('rejects private %s in the provider price',key=>{
 const r=structuredClone(fixture) as unknown as {provider_price:Record<string,unknown>};
 r.provider_price={status:'unavailable',[key]:'private'};expect(()=>parsePublicResponse(r)).toThrow();
});
it('parses actual r3 SQL/controller output including history, exact percentage and evaluated demand',()=>{
 expect(parsePublicResponse(structuredClone(fixture))).toEqual(fixture);
});
it.each(['latitude','review_reference','original_capture'])('rejects private %s in versioned analytics',key=>{
 const r=structuredClone(fixture) as unknown as {analytics:Record<string,unknown>};r.analytics[key]='private';
 expect(()=>parsePublicResponse(r)).toThrow();
});
it('rejects an invented quotation percentage',()=>{
 const r=structuredClone(fixture) as unknown as {quotation:{percentage_difference:{numerator:string}}};
 r.quotation.percentage_difference.numerator='151';expect(()=>parsePublicResponse(r)).toThrow();
});
it('rejects an invented historical price change',()=>{
 const r=structuredClone(fixture);r.analytics!.history.change!.numerator='1';expect(()=>parsePublicResponse(r)).toThrow();
});
it('rejects numerical demand forecast when observed demand is unavailable',()=>{
 const r=structuredClone(fixture);r.analytics!.demand={...r.analytics!.demand,status:'insufficient_history',buckets:[]};
 expect(()=>parsePublicResponse(r)).toThrow();
});
it('rejects fabricated model quality worse than the naive baseline',()=>{
 const r=structuredClone(fixture) as unknown as {analytics:{forecast:{mae:{numerator:string}}}};r.analytics.forecast.mae.numerator='99';
 expect(()=>parsePublicResponse(r)).toThrow();
});
it('rejects legacy v1 output carrying new analytics extensions',()=>{
 const r=structuredClone(fixture);r.product_version='pricing-product-v1';expect(()=>parsePublicResponse(r)).toThrow();
});
it('retains strict r3 DTO in owned saved history',()=>{
 const p=page();p.messages=messages(fixture);Object.assign(p.messages[1],{historical:true,authoritative:false});
 expect(parseConversationPage({data:p}).messages[1].response).toEqual(fixture);
});
it('shows quote arithmetic, source/freshness and separate observed-history/demand sections',()=>{
 render(<MemoryRouter><PricingAnalysisView response={fixture} active={false}/></MemoryRouter>);
 expect(screen.getByText(/absolute difference is TRY 30.00/)).toBeInTheDocument();
 expect(screen.getByText(/13.64%/)).toBeInTheDocument();
 expect(screen.getByText(/Admitted source classes: provider-declared, independently reviewed/)).toBeInTheDocument();
 expect(screen.getByText(/Provider confirmation dates:/)).toBeInTheDocument();
 expect(screen.getByRole('region',{name:'Historical listing observations'})).toBeInTheDocument();
 expect(screen.getByRole('region',{name:'Submitted-request demand'})).toBeInTheDocument();
 expect(screen.getByText(/does not establish real-world forecast accuracy/)).toBeInTheDocument();
 expect(screen.getByText(/median TRY 200.00/)).toBeInTheDocument();
 expect(screen.getAllByText(/first submitted requests\./)).toHaveLength(12);
});
it('shows expired reference state without offering an old package action',()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(Date.parse(fixture.pricing.expires_at)+1));
 render(<PricingAnalysisView response={fixture} active={false}/>);
 expect(screen.getByRole('status')).toHaveTextContent(/has expired/);
});
it('offers named package choices only for the active response',()=>{
 const r=structuredClone(fixture);r.scope_choice={status:'required',question:'Which defined package?',options:[{id:'fixture.package',label:'Synthetic tap replacement'}]};
 const choose=vi.fn(),view=render(<PricingAnalysisView response={r} active onPackage={choose}/>);
 fireEvent.click(screen.getByRole('button',{name:'Synthetic tap replacement'}));expect(choose).toHaveBeenCalledWith('fixture.package');
 view.rerender(<PricingAnalysisView response={r} active={false} onPackage={choose}/>);
 expect(screen.getByRole('button',{name:'Synthetic tap replacement'})).toBeDisabled();
});

it('shows actionable scope guidance when Backend supplies no registered choices',()=>{
 const r=structuredClone(fixture);r.scope_choice={status:'required',question:'Choose a package',options:[]};
 render(<PricingAnalysisView response={r} active onPackage={vi.fn()}/>);
 expect(screen.getByText(/No selectable package was supplied/)).toBeInTheDocument();
 expect(screen.queryByText('Choose a package')).not.toBeInTheDocument();
 expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
