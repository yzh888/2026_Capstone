import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { parsePublicResponse, parseConversationPage } from './aiV3Protocol';
import { syntheticPricingResponse } from '../test/pricingProductFixture';
import { page, conversation, messages } from '../test/aiV3Fixtures';
import { ConversationAssistant } from '../components/assistant/ConversationAssistant';
import type { AiConversationController } from '../hooks/useAiConversation';
afterEach(cleanup);
it('parses the actual explicitly synthetic PostgreSQL demonstration DTO',()=>{
 expect(parsePublicResponse(structuredClone(syntheticPricingResponse))).toEqual(syntheticPricingResponse);
});
it.each(['latitude','longitude','original_capture'])('rejects private %s fields in the price projection',key=>{
 const r=structuredClone(syntheticPricingResponse);(r.pricing as unknown as Record<string,unknown>)[key]='private';
 expect(()=>parsePublicResponse(r)).toThrow();
});
it('rejects a fabricated statistical range for an insufficient-data result',()=>{
 const r=structuredClone(syntheticPricingResponse);r.pricing.outcome='insufficient_data';r.pricing.reasons=['INSUFFICIENT_SAMPLES'];r.next_action='manual_search';
 expect(()=>parsePublicResponse(r)).toThrow();
});
it('rejects a synthetic reference relabelled as genuine production evidence',()=>{
 const r=structuredClone(syntheticPricingResponse);(r.pricing.data_source as {population:string}).population='marketplace_public_listings';
 expect(()=>parsePublicResponse(r)).toThrow();
});
it('rejects a false signed quotation difference',()=>{
 const r=structuredClone(syntheticPricingResponse) as unknown as {quotation:{difference_from_median:{numerator:string}}};r.quotation.difference_from_median.numerator='1';
 expect(()=>parsePublicResponse(r)).toThrow();
});
it('retains explicit historical non-authoritative Pricing responses in owner history',()=>{
 const p=page();p.messages=messages(syntheticPricingResponse);
 Object.assign(p.messages[1],{historical:true,authoritative:false});
 expect(parseConversationPage({data:p}).messages[1].response).toEqual(syntheticPricingResponse);
});
it('shows the deterministic explanation, quotation and synthetic source limitation',()=>{
 const c={owner:'synthetic-customer',conversation,messages:messages(syntheticPricingResponse),phase:'idle',draft:'',notice:'',errorCode:'',turn:null,
  canSend:true,canRetry:false,setDraft:vi.fn(),send:vi.fn(),retry:vi.fn(),reload:vi.fn(),remove:vi.fn(),startNew:vi.fn(),cooldownUntil:0,response:syntheticPricingResponse} as unknown as AiConversationController;
 render(<MemoryRouter><ConversationAssistant controller={c} onDetails={vi.fn()}/></MemoryRouter>);
 expect(screen.getByText(syntheticPricingResponse.message)).toBeInTheDocument();
 expect(screen.getByText(/Synthetic demonstration — not real market evidence/)).toBeInTheDocument();
 expect(screen.getByText(/Your current quotation is TRY 250.00/)).toBeInTheDocument();
 expect(screen.queryByLabelText('Synthetic Pricing development')).not.toBeInTheDocument();
});
