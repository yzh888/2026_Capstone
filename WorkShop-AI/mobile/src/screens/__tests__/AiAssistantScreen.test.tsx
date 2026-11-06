import { fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import i18n from '../../i18n';
import AiAssistantScreen from '../AiAssistantScreen';
import { useAiConversation } from '../../hooks/useAiConversation';
import { usePricingCapability } from '../../hooks/usePricingCapability';

jest.mock('@expo/vector-icons/MaterialIcons', () => () => null);
jest.mock('@react-navigation/bottom-tabs', () => ({ useBottomTabBarHeight: () => 0 }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'customer-1', roles: ['customer'] } }) }));
jest.mock('../../hooks/useAiConversation', () => ({ useAiConversation: jest.fn() }));
jest.mock('../../hooks/usePricingCapability', () => ({ usePricingCapability: jest.fn() }));
jest.mock('../../api/aiV3', () => ({ aiV3Api: { get: jest.fn() } }));
jest.mock('../../storage/aiRecent', () => ({
  recentConversationEntries: jest.fn(() => Promise.resolve([])),
  rememberConversation: jest.fn(() => Promise.resolve()),
  rememberConversationTitle: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../components/search/LocationAutocomplete', () => ({ LocationAutocomplete: () => null }));

let mockRouteParams: Record<string, string> = {};
const mockRouter = { push: jest.fn(), setParams: jest.fn() };
jest.mock('expo-router', () => ({ router: mockRouter, useLocalSearchParams: () => mockRouteParams, Redirect: () => null }));

const conversationHook = useAiConversation as jest.Mock;
const pricingHook = usePricingCapability as jest.Mock;
const baseController = {
  conversation: null, messages: [], turn: null, phase: 'empty', draft: '', notice: null, errorCode: '', cooldownUntil: 0,
  nextCursor: null, recoveryAvailable: false, canRetry: false, canSend: true,
  setDraft: jest.fn(), send: jest.fn(), retry: jest.fn(), reload: jest.fn(), loadMore: jest.fn(), remove: jest.fn(), startNew: jest.fn(),
};

let controller: any;

async function show() {
  return await render(<I18nextProvider i18n={i18n}><AiAssistantScreen /></I18nextProvider>);
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockRouteParams = {};
  controller = { ...baseController, setDraft: jest.fn(), send: jest.fn(), retry: jest.fn(), reload: jest.fn(), loadMore: jest.fn(), remove: jest.fn(), startNew: jest.fn() };
  conversationHook.mockImplementation(() => controller);
  pricingHook.mockReturnValue({ status: 'disabled', capability: null, retry: jest.fn() });
  await i18n.changeLanguage('en');
});

it('keeps the capability check but hides disabled Pricing and offers only two examples', async () => {
  await show();

  expect(pricingHook).toHaveBeenCalled();
  expect(screen.queryByText('AI Pricing is disabled. Ordinary AI assistance remains available.')).toBeNull();
  expect(screen.queryByText('AI Pricing')).toBeNull();
  expect(screen.getByText('How can I help you?')).toBeTruthy();
  expect(screen.getByText('Find a cleaning service')).toBeTruthy();
  expect(screen.getByText('I need an electrician')).toBeTruthy();
  expect(screen.queryByText('Plumbing repairs')).toBeNull();
  expect(screen.queryByText('Air conditioner servicing')).toBeNull();
  expect(screen.queryByText('Start new request')).toBeNull();

  await fireEvent.press(screen.getByLabelText('Your requests'));
  expect(await screen.findByText('Start new request')).toBeTruthy();
  await fireEvent.press(screen.getByText('Find a cleaning service'));
  expect(controller.setDraft).toHaveBeenCalledWith('Find a cleaning service');
});

it('shows handoff-specific failure and retries without exposing the ordinary Pricing card', async () => {
  const retry = jest.fn();
  mockRouteParams = {
    pricingQuoteId: '11111111-1111-4111-8111-111111111111',
    pricingLocationId: '22222222-2222-4222-8222-222222222222',
  };
  pricingHook.mockReturnValue({ status: 'request_failed', capability: null, retry });
  await show();

  expect(screen.getByText(/quote comparison is waiting for Pricing access/)).toBeTruthy();
  expect(screen.queryByText('Pricing access could not be checked. Ordinary AI assistance remains available.')).toBeNull();
  await fireEvent.press(screen.getByText('Retry Pricing access check'));
  expect(retry).toHaveBeenCalledTimes(1);
});

it('hides active location authority, shows saved service time, and avoids healthy Browse and role duplication', async () => {
  controller = {
    ...controller,
    phase: 'idle',
    conversation: {
      id: '33333333-3333-4333-8333-333333333333', state_revision: 1, created_at: '2026-10-31T00:00:00Z', updated_at: '2026-10-31T00:00:00Z',
      task_state: {
        problem_description: 'Need urgent cleaning', starts_at: '2026-10-31T22:00:00Z', ends_at: '2026-11-01T00:00:00Z', timezone: 'Australia/Sydney',
        metadata: { location: { district: 'Chippendale', city: 'Sydney', country_code: 'AU' }, location_authority: { status: 'active', revision: 1 } },
      },
    },
    messages: [
      { id: 'u1', turn_id: 'u1', sequence_no: '1', role: 'user', text: 'Need urgent cleaning', response: null, status: 'completed', error_code: null, created_at: '', finished_at: '' },
      { id: 'a1', turn_id: 'u1', sequence_no: '2', role: 'assistant', text: null, status: null, error_code: null, created_at: '', finished_at: '', response: {
        status: 'clarification', clarification: { question: 'How urgent is the work?', missing_fields: ['urgency'], options: ['Low', 'Normal', 'High'] },
        message: 'Please answer the task question to continue.', next_action: 'answer_clarification', task_revision: 1,
        metadata: { prompt_version: null, schema_version: 'ai-v3-phase3-decision-v1' },
      } },
    ],
  };
  await show();

  expect(screen.queryByText('You')).toBeNull();
  expect(screen.getAllByText('AI Assistant')).toHaveLength(1);
  expect(screen.queryByText('Confirmed location is active')).toBeNull();
  expect(screen.getByText(/Australia\/Sydney/)).toBeTruthy();
  expect(screen.queryByText('Service time set')).toBeNull();
  expect(screen.queryByText('Browse services manually')).toBeNull();
  expect(screen.queryByText(/0 \/ 2,000/)).toBeNull();
});

it('retains pending location feedback and reveals the character count near the limit', async () => {
  controller = {
    ...controller,
    phase: 'idle', draft: 'x'.repeat(1800),
    conversation: {
      id: '33333333-3333-4333-8333-333333333333', state_revision: 1, created_at: '', updated_at: '',
      task_state: { problem_description: null, starts_at: null, ends_at: null, timezone: null, metadata: { location: { district: 'Sydney', city: 'Sydney', country_code: 'AU' }, location_authority: { status: 'pending', revision: 1 } } },
    },
  };
  await show();

  expect(screen.getByText('Location confirmation is pending')).toBeTruthy();
  expect(screen.getByText('1800 / 2,000')).toBeTruthy();
});
