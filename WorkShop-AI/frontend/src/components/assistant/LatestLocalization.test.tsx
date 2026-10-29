import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { AiConversationHistory } from './AiConversationHistory';
import { PricingAnalysisView } from './PricingAnalysisView';
import { ProviderDemandForecastPage } from '../../pages/ProviderDemandForecastPage';
import { demandForecastApi } from '../../api/demandForecast';
import { syntheticPricingResponse } from '../../test/pricingProductFixture';
import { conversation, messages } from '../../test/aiV3Fixtures';
import type { AiConversationController } from '../../hooks/useAiConversation';
import type { PublicResponse } from '../../types/aiV3';

vi.mock('../../api/demandForecast',()=>({demandForecastApi:{catalogue:vi.fn(),forecast:vi.fn()}}));
beforeEach(async()=>{vi.clearAllMocks();await i18n.changeLanguage('en');});
afterEach(async()=>{cleanup();await i18n.changeLanguage('en');});
const clarification:PublicResponse={status:'clarification',message:'Please answer the task question to continue.',next_action:'answer_clarification',task_revision:1,metadata:{prompt_version:null,schema_version:'ai-v3-phase3-decision-v1'},clarification:{question:'How urgent is the work?',missing_fields:['urgency'],options:['Low','Normal','High']}};
function controller(response:PublicResponse){return {owner:'sample',conversation,messages:messages(response),phase:'idle',freshness:'confirmed',draft:'',notice:null,turn:null,canSend:true,canRetry:false,nextCursor:null,cooldownUntil:0,reload:vi.fn(),retry:vi.fn(),loadMore:vi.fn()} as unknown as AiConversationController;}

it('translates saved history controls and sends the original clarification option',async()=>{
 const c=controller(clarification),answer=vi.fn();
 render(<MemoryRouter><AiConversationHistory controller={c} onDetails={vi.fn()} onAnswer={answer}/></MemoryRouter>);
 expect(screen.getByText('How urgent is the work?')).toBeInTheDocument();
 await act(()=>i18n.changeLanguage('tr'));
 expect(screen.getByText('İş ne kadar acil?')).toBeInTheDocument();
 expect(screen.getByText('The sink leaks')).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Kayıtlı konuşmayı yeniden yükle'})).toBeInTheDocument();
 await userEvent.click(screen.getByRole('button',{name:'Yüksek'}));
 expect(answer).toHaveBeenCalledWith('High');
 expect(c.reload).not.toHaveBeenCalled();
 expect(c.retry).not.toHaveBeenCalled();
});

it('keeps unknown model text through language changes',async()=>{
 const response={...clarification,message:'Custom model advice.',clarification:{...clarification.clarification!,question:'Custom model question?'}};
 render(<MemoryRouter><AiConversationHistory controller={controller(response)} onDetails={vi.fn()} onAnswer={vi.fn()}/></MemoryRouter>);
 await act(()=>i18n.changeLanguage('tr'));
 expect(screen.getByText('Custom model advice.')).toBeInTheDocument();
 expect(screen.getByText('Custom model question?')).toBeInTheDocument();
});

it('translates price-reference labels and known caveats while preserving source content',async()=>{
 const response=structuredClone(syntheticPricingResponse);
 response.scope_choice={status:'required',question:'Provider package question',options:[{id:'original-package',label:'Unchanged provider package'}]};
 const selected=vi.fn();
 render(<PricingAnalysisView response={response} active onPackage={selected}/>);
 await act(()=>i18n.changeLanguage('tr'));
 expect(screen.getByText('Karşılaştırılabilir paket')).toBeInTheDocument();
 expect(screen.getByText('Yayımlanmış ilan fiyatları referanstır; asıl iş için sağlayıcıdan teklif isteyin.')).toBeInTheDocument();
 expect(screen.getByText(syntheticPricingResponse.message)).toBeInTheDocument();
 expect(screen.getByText(/Synthetic standard job/)).toBeInTheDocument();
 await userEvent.click(screen.getByRole('button',{name:'Unchanged provider package'}));
 expect(selected).toHaveBeenCalledWith('original-package');
 expect(response.pricing.statistics).toEqual(syntheticPricingResponse.pricing.statistics);
});

it('localises forecast categories and proxy notice without another request',async()=>{
 vi.mocked(demandForecastApi.catalogue).mockResolvedValue({categories:['plumbing'],supportedCategories:['plumbing'],regions:['Şahinbey']});
 vi.mocked(demandForecastApi.forecast).mockResolvedValue({category:'plumbing',region:'Şahinbey',history:[],forecast:[{date:'2026-01-01',predicted:2.5,low:1,high:4}],model:{name:'seasonal-weekday-mean-v1',trainingEnd:'2025-12-31',source:'municipal-proxy',isProxy:true,notice:'Demo estimate only. This municipal proxy is not commercial marketplace demand and must be recalibrated with WorkShop requests and bookings.'}});
 render(<ProviderDemandForecastPage/>);
 await screen.findByRole('option',{name:'Plumbing'});
 await userEvent.click(screen.getByRole('button',{name:'Generate forecast'}));
 await screen.findByRole('heading',{name:'Expected request volume'});
 await act(()=>i18n.changeLanguage('tr'));
 expect(screen.getByRole('option',{name:'Tesisat'})).toHaveValue('plumbing');
 expect(screen.getByText(/Bu belediye verileri ticari pazar yeri talebini temsil etmez/)).toBeInTheDocument();
 expect(screen.getByText('2,5')).toBeInTheDocument();
 expect(demandForecastApi.catalogue).toHaveBeenCalledTimes(1);
 expect(demandForecastApi.forecast).toHaveBeenCalledTimes(1);
 expect(demandForecastApi.forecast).toHaveBeenCalledWith('plumbing','Şahinbey',7);
});
