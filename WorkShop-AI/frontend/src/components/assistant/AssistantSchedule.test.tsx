import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConversationAssistant } from './ConversationAssistant';
import { useAiConversation } from '../../hooks/useAiConversation';
import { useAuth } from '../../auth/AuthContext';
import { apiRequest } from '../../api/client';
import { conversationId, page, turn } from '../../test/aiV3Fixtures';
vi.mock('../../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../api/client', () => ({ apiRequest: vi.fn() }));
const context = { starts_at: '2026-10-10T10:00:00+03:00', ends_at: '2026-10-10T12:00:00+03:00', timezone: 'Europe/Istanbul' };
function Workspace({ id = conversationId }: { id?: string }) {
  const c = useAiConversation(id);
  return <ConversationAssistant controller={c} onDetails={vi.fn()} initialLocation={{ latitude: 40.99, longitude: 29.029, label: 'Kadıköy, Istanbul' }} />;
}
beforeEach(() => {
  vi.resetAllMocks(); vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  vi.mocked(apiRequest).mockImplementation(async (_path, options) => options?.method === 'POST' ? { data: turn() } : { data: page() });
});
afterEach(cleanup);
const posts = () => vi.mocked(apiRequest).mock.calls.filter(([, options]) => options?.method === 'POST');
async function fill() {
  await waitFor(() => expect(screen.getByLabelText('Requested date (optional)')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Requested date (optional)'), { target: { value: '2026-10-10' } });
  fireEvent.change(screen.getByLabelText('Requested start time'), { target: { value: '10:00' } });
  fireEvent.change(screen.getByLabelText('Requested end time'), { target: { value: '12:00' } });
  await userEvent.selectOptions(screen.getByLabelText('Service timezone'), 'Europe/Istanbul');
}
it('uses the real hook/API serializer to continue the same conversation with schedule and location; editing sends nothing', async () => {
  render(<MemoryRouter><Workspace /></MemoryRouter>); await fill();
  expect(posts()).toHaveLength(0);
  await userEvent.type(screen.getByLabelText('Your service request or reply'), 'No special requirements.');
  await userEvent.click(screen.getByRole('button', { name: 'Send to AI' }));
  await waitFor(() => expect(posts()).toHaveLength(1));
  const [path, options, authenticated] = posts()[0];
  expect(path).toBe(`/ai-v3/conversations/${conversationId}/messages`); expect(authenticated).toBe(true);
  expect(JSON.parse(options!.body as string)).toMatchObject({ text: 'No special requirements.', expected_revision: 7, context: { ...context, location: { latitude: 40.99, longitude: 29.029, label: 'Kadıköy, Istanbul', precision: 'area_centre' } } });
  expect(vi.mocked(apiRequest).mock.calls.every(([p]) => p.startsWith('/ai-v3/conversations/'))).toBe(true);
  await waitFor(() => expect(screen.getByLabelText('Requested end time')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Requested end time'), { target: { value: '13:00' } });
  expect(screen.getByLabelText('Requested end time')).toHaveValue('13:00'); expect(posts()).toHaveLength(1);
});
it('blocks an invalid interval and lets the user correct it before sending', async () => {
  render(<MemoryRouter><Workspace /></MemoryRouter>); await fill();
  await userEvent.type(screen.getByLabelText('Your service request or reply'), 'Drain repair');
  fireEvent.change(screen.getByLabelText('Requested end time'), { target: { value: '09:00' } });
  await userEvent.click(screen.getByRole('button', { name: 'Send to AI' }));
  expect(screen.getByRole('alert')).toHaveTextContent('End time must be after start time'); expect(posts()).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('Requested end time'), { target: { value: '12:00' } });
  await userEvent.click(screen.getByRole('button', { name: 'Send to AI' })); await waitFor(() => expect(posts()).toHaveLength(1));
});
it('unmounting the account workspace discards unsent schedule state', async () => {
  const view = render(<MemoryRouter><Workspace key="customer-a" /></MemoryRouter>); await fill();
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer-b', roles: ['customer'] } } as ReturnType<typeof useAuth>);
  view.rerender(<MemoryRouter><Workspace key="customer-b" /></MemoryRouter>);
  expect(screen.getByLabelText('Requested date (optional)')).toHaveValue('');
  expect(screen.getByLabelText('Service timezone')).toHaveValue(''); expect(posts()).toHaveLength(0);
});
