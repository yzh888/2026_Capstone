import { render,screen,cleanup,waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { PricingDeclarationEditor } from './PricingDeclarationEditor';
import { apiRequest } from '../../api/client';
vi.mock('../../api/client',()=>({apiRequest:vi.fn()}));
const source={source_revision:'2026-10-22T01:00:00.000000Z',amount_minor:'90071992547409930',currency:'TRY',review_status:'unknown',details:null};
beforeEach(()=>vi.mocked(apiRequest).mockResolvedValue({pricing:source}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
it('keeps legacy basis and inclusions unknown rather than assigning defaults',async()=>{
 render(<PricingDeclarationEditor kind="service" id="synthetic-listing"/>);
 await screen.findByText(/Metadata status: unknown/);
 expect(screen.getByLabelText('Price type')).toHaveValue('');expect(screen.getByLabelText('Unit')).toHaveValue('');
 expect(screen.getByLabelText('materials')).toHaveValue('');expect(screen.getByLabelText('quantity')).toHaveValue('');
});
it('submits explicit terms against the exact string amount and source revision',async()=>{
 render(<PricingDeclarationEditor kind="service" id="synthetic-listing"/>);await screen.findByText(/Metadata status: unknown/);
 const user=userEvent.setup();await user.selectOptions(screen.getByLabelText('Price type'),'fixed');await user.selectOptions(screen.getByLabelText('Unit'),'job');
 for(const [label,value]of Object.entries({quantity:'1','scope key':'synthetic.job','scope version':'v1',label:'Synthetic job','terms key':'synthetic.terms','terms version':'v1','fraction digits':'2','registry version':'test-currencies-v1'}))await user.type(screen.getByLabelText(label),value);
 for(const label of ['labor','materials','tax','travel'])await user.selectOptions(screen.getByLabelText(label),'included');
 await user.click(screen.getByRole('button',{name:'Confirm current price and terms'}));
 await waitFor(()=>expect(apiRequest).toHaveBeenCalledWith('/pricing-declarations/service/synthetic-listing',expect.objectContaining({method:'PUT'})));
 const body=JSON.parse((vi.mocked(apiRequest).mock.calls.find(c=>c[1]?.method==='PUT')![1]!.body as string));
 expect(body.expected_amount_minor).toBe(source.amount_minor);expect(body.expected_revision).toBe(source.source_revision);
 expect(body.details.basis).toEqual({price_kind:'fixed',unit:'job',quantity:'1'});expect(body.details.scope.inclusions.materials).toBe('included');
 expect(body.details).not.toHaveProperty('verified');
 await screen.findByText(/Independent review is pending/);
});
it('uses the provider quote collection endpoint for a quotation',async()=>{
 render(<PricingDeclarationEditor kind="quote" id="synthetic-quote"/>);
 await waitFor(()=>expect(apiRequest).toHaveBeenCalledWith('/pricing-declarations/quote/synthetic-quote'));
});
