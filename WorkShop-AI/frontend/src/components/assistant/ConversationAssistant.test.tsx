import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ConversationAssistant } from './ConversationAssistant';
import type { AiConversationController } from '../../hooks/useAiConversation';
import { clarification, conversation, grounded, messages, responseFor } from '../../test/aiV3Fixtures';
import { recommendationApi } from '../../api/recommendations';
vi.mock('../../api/recommendations', () => ({ recommendationApi: { recommend: vi.fn(), guide: vi.fn(), preview: vi.fn() } }));
afterEach(cleanup);
function controller(overrides: Partial<AiConversationController> = {}): AiConversationController {
  return { conversation, messages: messages(), phase:'idle', draft:'Repair the sink', notice:null,freshness:'confirmed',nextCursor:null,recoveryAvailable:false,loadMore:vi.fn().mockResolvedValue(undefined), errorCode:'', turn:null, cooldownUntil:0, response:clarification,
    canSend:true,canRetry:false,setDraft:vi.fn(),send:vi.fn().mockResolvedValue(undefined),retry:vi.fn().mockResolvedValue(undefined),reload:vi.fn().mockResolvedValue(undefined),remove:vi.fn().mockResolvedValue(true),startNew:vi.fn(),...overrides };
}
function mount(c: AiConversationController) { return render(<MemoryRouter><ConversationAssistant controller={c} onDetails={vi.fn()} /></MemoryRouter>); }
it('renders escaped left/right user and assistant messages and sends free text', async () => {
  const c = controller({ messages: [{ ...messages()[0], text:'<script>private()</script>' },messages()[1]] }); mount(c);
  expect(screen.getByText('<script>private()</script>')).toBeInTheDocument(); expect(document.querySelector('script')).toBeNull();
  expect(screen.getByLabelText('Your message')).toHaveClass('assistant-bubble--user'); expect(screen.getByLabelText('Assistant response')).toHaveClass('assistant-bubble--assistant');
  await userEvent.click(screen.getByRole('button', { name:'Send to AI' })); expect(c.send).toHaveBeenCalledWith('Repair the sink',null);
});
it('renders clarification and uses the same controller for an ordinary next-turn option', async () => {
  const c = controller(); mount(c); expect(screen.getByRole('heading',{name:'Is the leak coming from a tap or from the drain?'})).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button',{name:'Tap'})); expect(c.setDraft).toHaveBeenCalledWith('Tap'); expect(c.send).not.toHaveBeenCalled();
  cleanup();mount({...c,draft:'Tap'});await userEvent.click(screen.getByRole('button',{name:'Send to AI'}));expect(c.send).toHaveBeenCalledWith('Tap',null);
  expect(recommendationApi.recommend).not.toHaveBeenCalled();
});
it.each(['loading','sending','processing'] as const)('disables the composer while %s', phase => {
  mount(controller({ phase,canSend:false })); expect(screen.getByRole('textbox',{name:'Your service request or reply'})).toBeDisabled(); expect(screen.getByRole('status')).toBeInTheDocument();
});
it.each(['no_match','unavailable','out_of_scope'] as const)('renders %s with a manual-browse action and continued input', status => {
  const response = status === 'no_match' ? grounded([]) : responseFor(status); mount(controller({ messages:messages(response),response }));
  expect(screen.getByText(response.message)).toBeInTheDocument(); expect(screen.getByRole('link',{name:'Browse services manually'})).toHaveAttribute('href','/customer/search');
  expect(screen.getByRole('button',{name:'Send to AI'})).toBeEnabled(); expect(screen.queryByRole('button',{name:'View details'})).not.toBeInTheDocument();
});
it('offers explicit same-request retry and reload while preserving an uncertain draft', async () => {
  const c = controller({ phase:'uncertain',canSend:false,canRetry:true,notice:{error:new Error('Delivery is uncertain.')} }); mount(c);
  expect(screen.getByRole('textbox',{name:'Your service request or reply'})).toHaveValue('Repair the sink');
  await userEvent.click(screen.getByRole('button',{name:'Retry same request'})); expect(c.retry).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button',{name:'Reload saved conversation'})); expect(c.reload).toHaveBeenCalledTimes(1);
});
