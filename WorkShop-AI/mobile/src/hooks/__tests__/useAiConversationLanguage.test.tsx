import { act, renderHook } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';

import { aiV3Api } from '../../api/aiV3';
import i18n from '../../i18n';
import { useAiConversation } from '../useAiConversation';

jest.mock('../../api/aiV3', () => ({ aiV3Api: { create: jest.fn(), get: jest.fn(), submit: jest.fn(), remove: jest.fn() } }));
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-1' } }) }));
jest.mock('../../storage/aiRecent', () => ({ rememberConversation: jest.fn(() => Promise.resolve()) }));
jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));

const id = '11111111-1111-4111-8111-111111111111';
const turnId = '22222222-2222-4222-8222-222222222222';
const conversation = { id, state_revision: 0, task_state: {}, created_at: '2026-10-18T00:00:00Z', updated_at: '2026-10-18T00:00:00Z' };
const origin = { id: turnId, turn_id: turnId, sequence_no: '1', role: 'user', text: 'Need cleaning', response: null, status: 'completed', error_code: null, created_at: conversation.created_at, finished_at: conversation.created_at };
const result = { conversation_id: id, turn_id: turnId, status: 'completed', error_code: null, response: null };
const page = { ...conversation, state_revision: 1, messages: [origin], next_cursor: null };

const api = aiV3Api as jest.Mocked<typeof aiV3Api>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

// Rerenders whenever the language changes, like the real screen does.
function useConversationInApp() {
  useTranslation();
  return useAiConversation(undefined, jest.fn());
}

function wrapper({ children }: PropsWithChildren) {
  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('en');
  api.create.mockResolvedValue(conversation as never);
  api.submit.mockResolvedValue(result as never);
  api.get.mockResolvedValue(page as never);
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('sends the selected app language when a conversation is created', async () => {
  const { result: hook } = await renderHook(useConversationInApp, { wrapper });
  await act(async () => { await i18n.changeLanguage('tr'); });
  await act(async () => { await hook.current.send('Kombi arızası'); });

  expect(api.create).toHaveBeenCalledTimes(1);
  expect(api.create.mock.calls[0][0].locale).toBe('tr');
  // Message turns never carry a locale.
  expect(api.submit.mock.calls[0][1]).not.toHaveProperty('locale');
});

it('does not create again or resend when the language changes during and after a turn', async () => {
  const pending = deferred<typeof conversation>();
  api.create.mockReturnValueOnce(pending.promise as never);
  const { result: hook } = await renderHook(useConversationInApp, { wrapper });

  let sending: Promise<void> = Promise.resolve();
  await act(async () => { sending = hook.current.send('Need cleaning'); });
  await act(async () => { await i18n.changeLanguage('tr'); });
  await act(async () => { pending.resolve(conversation); await sending; });
  await act(async () => { await i18n.changeLanguage('en'); });
  await act(async () => { await i18n.changeLanguage('tr'); });

  expect(api.create).toHaveBeenCalledTimes(1);
  expect(api.create.mock.calls[0][0].locale).toBe('en');
  expect(api.submit).toHaveBeenCalledTimes(1);
  expect(api.get).toHaveBeenCalledTimes(1);
  expect(hook.current.phase).toBe('idle');
});

it('retries with the original creation payload after a language change', async () => {
  api.create.mockRejectedValueOnce(new TypeError('Offline'));
  const { result: hook } = await renderHook(useConversationInApp, { wrapper });
  await act(async () => { await i18n.changeLanguage('tr'); });
  await act(async () => { await hook.current.send('Need cleaning'); });
  expect(hook.current.phase).toBe('uncertain');
  const firstPayload = api.create.mock.calls[0][0];
  expect(firstPayload.locale).toBe('tr');

  await act(async () => { await i18n.changeLanguage('en'); });
  // A language change alone sends nothing.
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(api.submit).not.toHaveBeenCalled();

  await act(async () => { await hook.current.retry(); });
  expect(api.create).toHaveBeenCalledTimes(2);
  expect(api.create.mock.calls[1][0]).toEqual(firstPayload);
  expect(api.submit).toHaveBeenCalledTimes(1);
});
