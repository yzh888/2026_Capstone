import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { supportApi } from '../api/support';
import { providerApi } from '../api/provider';
import { bookingsApi } from '../api/bookings';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { Layout } from '../components/Layout';
import { MessagesPage, mergeMessages } from './MessagesPage';
import type { Conversation, Message, ProviderProfile, ServiceRequest } from '../types/api';
const socket = vi.hoisted(() => ({ connected: false, on: vi.fn(), off: vi.fn(), emit: vi.fn(), connect: vi.fn(), disconnect: vi.fn() }));
vi.mock('socket.io-client', () => ({ io: () => socket }));
vi.mock('../api/support', () => ({ supportApi: { customerActivityNotifications: vi.fn(), providerUnreadMessageNotifications: vi.fn(), providerActivityNotifications: vi.fn(), list: vi.fn(), listAll: vi.fn(), get: vi.fn(), messages: vi.fn(), createConversation: vi.fn(), sendMessage: vi.fn(), unreadMessageNotifications: vi.fn(), markNotificationRead: vi.fn() } }));
vi.mock('../api/provider', () => ({ providerApi: { getPublic: vi.fn(), getCurrent: vi.fn() } }));
vi.mock('../api/bookings', () => ({ bookingsApi: { provider: vi.fn(), request: vi.fn() } }));
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
const c: Conversation = { id: 'c1', customerId: 'customer', providerId: 'p1', serviceRequestId: null, bookingId: null, createdAt: '2026-09-16T00:00:00Z', updatedAt: '2026-09-16T00:00:00Z' };
const m: Message = { id: 'm1', conversationId: 'c1', senderId: 'customer', body: 'Original enquiry', sentAt: '2026-09-16T00:00:00Z', readAt: null };
function auth(id = 'customer') { vi.mocked(useAuth).mockReturnValue({ user: { id, roles: ['customer', 'provider'] } } as ReturnType<typeof useAuth>); }
function mount(path = '/customer/messages/c1') {
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route element={<Layout />}><Route path="/customer/messages" element={<MessagesPage />} /><Route path="/customer/messages/new" element={<MessagesPage />} /><Route path="/customer/messages/:conversationId" element={<MessagesPage />} /><Route path="/provider/messages" element={<MessagesPage />} /><Route path="/provider/messages/:conversationId" element={<MessagesPage />} /></Route></Routes></MemoryRouter>);
}
beforeEach(() => {
  vi.resetAllMocks(); auth();
  vi.mocked(supportApi.customerActivityNotifications).mockResolvedValue([]);
  vi.mocked(supportApi.providerUnreadMessageNotifications).mockImplementation((..._args) => supportApi.unreadMessageNotifications());
  vi.mocked(supportApi.providerActivityNotifications).mockResolvedValue({ requests: [], bookings: [] });
  vi.mocked(supportApi.list).mockResolvedValue({ conversations: [c, { ...c, id: 'c2' }], pagination: { page: 1, limit: 20, total: 2, totalPages: 1 } });
  vi.mocked(supportApi.listAll).mockResolvedValue([c, { ...c, id: 'c2' }]);
  vi.mocked(providerApi.getCurrent).mockResolvedValue({ provider: { id: 'my-provider' } as ProviderProfile });
  vi.mocked(supportApi.get).mockResolvedValue({ conversation: c });
  vi.mocked(providerApi.getPublic).mockResolvedValue({ provider: { businessName: 'Alex Services' } as ProviderProfile });
  vi.mocked(bookingsApi.provider).mockResolvedValue({ provider: { businessName: 'Alex Services' } as ProviderProfile });
  vi.mocked(bookingsApi.request).mockResolvedValue({ serviceRequest: { rawQuery: 'General enquiry' } as ServiceRequest });
  vi.mocked(supportApi.messages).mockResolvedValue({ messages: [m], oldestPage: 1, lastPage: 1 });
  vi.mocked(supportApi.unreadMessageNotifications).mockResolvedValue([]);
  vi.mocked(supportApi.markNotificationRead).mockResolvedValue({ notification: {} } as never);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
describe('Messages workspace', () => {
  it('shows one navigation entry for a dual-role account and no read receipt', async () => {
    mount(); await screen.findByText('Original enquiry');
    expect(screen.getAllByRole('link', { name: /^Messages$/ })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Alex Services' })).toBeInTheDocument();
    expect(screen.queryByText(/read receipt|unread/i)).not.toBeInTheDocument();
  });
  it('keeps the legacy new-conversation route by opening a reusable conversation', async () => {
    mount('/customer/messages/new?providerId=p1');
    await screen.findByRole('heading', { name: 'Alex Services' });
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    expect(screen.queryByText(/awaiting backend support/)).not.toBeInTheDocument();
    expect(supportApi.createConversation).not.toHaveBeenCalled();
    expect(screen.getByText('Conversation ref · c1').closest('a')).toHaveAttribute('href', '/customer/messages/c1');
  });
  it('keeps text after uncertain delivery and never automatically retries', async () => {
    const user = userEvent.setup(); mount(); await screen.findByText('Original enquiry');
    vi.mocked(supportApi.sendMessage).mockRejectedValue(new ApiError('Network', null, 'NETWORK_ERROR', undefined));
    await user.type(screen.getByLabelText('Your message'), 'Can you help?');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    await screen.findByText(/Delivery could not be confirmed/);
    expect(screen.getByLabelText('Your message')).toHaveValue('Can you help?');
    expect(supportApi.sendMessage).toHaveBeenCalledTimes(1);
  });
  it('prevents duplicate sends and deduplicates confirmed messages when loading earlier history', async () => {
    vi.mocked(supportApi.messages).mockResolvedValue({ messages: [m], oldestPage: 2, lastPage: 2 });
    const user = userEvent.setup(); mount(); await screen.findByText('Original enquiry');
    let resolve!: (value: { message: Message }) => void;
    vi.mocked(supportApi.sendMessage).mockReturnValue(new Promise((r) => { resolve = r; }));
    await user.type(screen.getByLabelText('Your message'), 'Thanks');
    await user.dblClick(screen.getByRole('button', { name: 'Send message' }));
    expect(supportApi.sendMessage).toHaveBeenCalledTimes(1);
    const sent = { ...m, id: 'm2', body: 'Thanks', sentAt: '2026-09-16T00:01:00Z' };
    await act(async () => resolve({ message: sent }));
    expect(screen.getByLabelText('Your message')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Refresh messages' })).not.toBeInTheDocument();
    const earlier = { ...m, id: 'earlier', body: 'Earlier enquiry', sentAt: '2026-09-15T00:00:00Z' };
    vi.mocked(supportApi.messages).mockResolvedValue({ messages: [earlier, m, sent], oldestPage: 1, lastPage: 2 });
    await user.click(screen.getByRole('button', { name: 'Load earlier messages' }));
    await screen.findByText('Earlier enquiry');
    expect(supportApi.messages).toHaveBeenLastCalledWith('c1', { beforePage: 1 }, expect.any(AbortSignal));
    await waitFor(() => expect(screen.getAllByText('Thanks')).toHaveLength(1));
    expect(supportApi.sendMessage).toHaveBeenCalledTimes(1);
  });
  it('retains messages when earlier history fails and recovers through Retry messages', async () => {
    vi.mocked(supportApi.messages).mockResolvedValue({ messages: [m], oldestPage: 2, lastPage: 2 });
    const user = userEvent.setup(); mount(); await screen.findByText('Original enquiry');
    vi.mocked(supportApi.messages).mockRejectedValueOnce(new Error('Connection unavailable'));
    await user.click(screen.getByRole('button', { name: 'Load earlier messages' }));
    await screen.findByText('Connection unavailable');
    expect(screen.getByText('Original enquiry')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry messages' })).toBeInTheDocument();
    vi.mocked(supportApi.messages).mockResolvedValue({ messages: [m], oldestPage: 2, lastPage: 2 });
    await user.click(screen.getByRole('button', { name: 'Retry messages' }));
    await waitFor(() => expect(screen.queryByText('Connection unavailable')).not.toBeInTheDocument());
    expect(screen.getAllByText('Original enquiry')).toHaveLength(1);
    expect(supportApi.messages).toHaveBeenCalledTimes(3);
    expect(supportApi.sendMessage).not.toHaveBeenCalled();
  });
  it('ignores a late response from the previous conversation', async () => {
    let resolve!: (value: { messages: Message[]; oldestPage: number; lastPage: number }) => void;
    vi.mocked(supportApi.messages).mockImplementation((id) => id === 'c1' ? new Promise((r) => { resolve = r; }) : Promise.resolve({ messages: [{ ...m, id: 'other', conversationId: 'c2', body: 'Second conversation' }], oldestPage: 1, lastPage: 1 }));
    vi.mocked(supportApi.get).mockImplementation(async (id) => ({ conversation: { ...c, id } }));
    const user = userEvent.setup(); mount();
    await waitFor(() => expect(supportApi.messages).toHaveBeenCalled());
    await user.click(screen.getByText('Conversation ref · c2').closest('a')!);
    await screen.findByText('Second conversation');
    await act(async () => resolve({ messages: [m], oldestPage: 1, lastPage: 1 }));
    expect(screen.queryByText('Original enquiry')).not.toBeInTheDocument();
  });
  it('distinguishes denied access from an empty message history', async () => {
    vi.mocked(supportApi.get).mockRejectedValue(new ApiError('You do not have access.', 403, 'FORBIDDEN', undefined));
    mount(); await screen.findByText('You do not have access.');
    expect(screen.queryByText('No messages yet.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
  });
  it('provider can reply to an existing customer conversation', async () => {
    auth('provider-user');
    vi.mocked(providerApi.getCurrent).mockResolvedValue({ provider: { id: 'p1' } as ProviderProfile });
    vi.mocked(supportApi.sendMessage).mockResolvedValue({ message: { ...m, id: 'reply', senderId: 'provider-user', body: 'Yes, available' } });
    const user = userEvent.setup(); mount('/provider/messages/c1'); await screen.findByText('Original enquiry');
    await user.type(screen.getByLabelText('Your message'), 'Yes, available');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    await screen.findByText('Yes, available');
    expect(supportApi.sendMessage).toHaveBeenCalledWith('c1', 'Yes, available');
  });

  it('clears private messages on account logout', async () => {
    const view = mount(); await screen.findByText('Original enquiry');
    vi.mocked(useAuth).mockReturnValue({ user: null } as ReturnType<typeof useAuth>);
    view.rerender(<MemoryRouter><MessagesPage /></MemoryRouter>);
    expect(screen.queryByText('Original enquiry')).not.toBeInTheDocument();
  });
  it('keeps provider messages separate from personal enquiries and unrelated providers', async () => {
    const incoming = { ...c, id: 'incoming', customerId: 'another-customer', providerId: 'my-provider' };
    const unrelated = { ...incoming, id: 'unrelated', providerId: 'someone-else' };
    vi.mocked(supportApi.listAll).mockResolvedValue([c, incoming, unrelated]);
    mount('/provider/messages');
    await screen.findByText('Conversation ref · incoming');
    expect(screen.queryByText('Conversation ref · c1')).not.toBeInTheDocument();
    expect(screen.queryByText('Conversation ref · unrelated')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^My enquiries$/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Messages$/ })).toHaveAttribute('href', '/customer/messages');
  });
  it('shows an incoming-message empty state rather than customer-side conversations', async () => {
    mount('/provider/messages');
    await screen.findByText(/No customer messages yet/);
    expect(screen.queryByText('Conversation ref · c1')).not.toBeInTheDocument();
  });
  it('shows only personal enquiries for a customer-only account without fetching a provider profile', async () => {
    vi.mocked(useAuth).mockReturnValue({ user: { id: 'customer', roles: ['customer'] } } as ReturnType<typeof useAuth>);
    mount('/customer/messages'); await screen.findByText('Conversation ref · c1');
    expect(providerApi.getCurrent).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Customer messages' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Messages$/ })).toHaveAttribute('href', '/customer/messages');
  });
  it('requires an explicit workspace switch for a customer conversation opened on the provider side', async () => {
    const user = userEvent.setup(); mount('/provider/messages/c1');
    await screen.findByRole('heading', { name: 'This conversation belongs to your customer workspace' });
    expect(supportApi.messages).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Your message')).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Switch to Customer and open conversation' }));
    await screen.findByText('Original enquiry');
    expect(screen.getByRole('link', { name: '← My enquiries' })).toHaveAttribute('href', '/customer/messages');
  });
  it('opens incoming messages with the customer as the conversation partner', async () => {
    const incoming = { ...c, id: 'incoming', customerId: 'client-1234', providerId: 'my-provider' };
    vi.mocked(supportApi.listAll).mockResolvedValue([incoming, c]);
    vi.mocked(supportApi.get).mockResolvedValue({ conversation: incoming });
    mount('/provider/messages/incoming'); await screen.findByText('Original enquiry');
    expect(screen.getByRole('heading', { name: 'Customer' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← Customer messages' })).toHaveAttribute('href', '/provider/messages');
    expect(screen.queryByText('Conversation ref · c1')).not.toBeInTheDocument();
  });
  it('deduplicates messages by ID and keeps chronological ordering', () => {
    const later = { ...m, id: 'm2', sentAt: '2026-09-17T00:00:00Z' };
    expect(mergeMessages([later, m], [m, later]).map((item) => item.id)).toEqual(['m1', 'm2']);
  });
  it('shows dots only for conversations with unread message notifications', async () => {
    vi.mocked(supportApi.unreadMessageNotifications).mockResolvedValue([
      { id: 'n1', type: 'message_received', metadata: { conversationId: 'c1' } },
    ] as never);
    mount('/customer/messages');
    const unread = await screen.findByText('Conversation ref · c1');
    const read = screen.getByText('Conversation ref · c2');
    expect(unread.closest('a')?.querySelector('.message-unread-dot')).toBeInTheDocument();
    expect(read.closest('a')?.querySelector('.message-unread-dot')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('link', { name: 'Messages' }).querySelector('.message-unread-dot')).toBeInTheDocument());
  });
  it('clears only successfully read notifications when a conversation opens', async () => {
    vi.mocked(supportApi.unreadMessageNotifications).mockResolvedValue([
      { id: 'n1', type: 'message_received', metadata: { conversationId: 'c1' } },
      { id: 'n2', type: 'message_received', metadata: { conversationId: 'c2' } },
    ] as never);
    mount('/customer/messages/c1');
    await waitFor(() => expect(supportApi.markNotificationRead).toHaveBeenCalledWith('n1'));
    await waitFor(() => expect(screen.getByText('Conversation ref · c1').closest('a')?.querySelector('.message-unread-dot')).not.toBeInTheDocument());
    expect(screen.getByText('Conversation ref · c2').closest('a')?.querySelector('.message-unread-dot')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Messages' }).querySelector('.message-unread-dot')).toBeInTheDocument();
  });
  it('clears the navigation dot after the last unread conversation is opened', async () => {
    vi.mocked(supportApi.unreadMessageNotifications).mockResolvedValue([
      { id: 'n1', type: 'message_received', metadata: { conversationId: 'c1' } },
    ] as never);
    mount('/customer/messages/c1');
    await waitFor(() => expect(supportApi.markNotificationRead).toHaveBeenCalledWith('n1'));
    await waitFor(() => expect(screen.getByRole('link', { name: 'Messages' }).querySelector('.message-unread-dot')).not.toBeInTheDocument());
  });
  it('keeps the dot when marking a notification read fails', async () => {
    vi.mocked(supportApi.unreadMessageNotifications).mockResolvedValue([
      { id: 'n1', type: 'message_received', metadata: { conversationId: 'c1' } },
    ] as never);
    vi.mocked(supportApi.markNotificationRead).mockRejectedValue(new Error('Unavailable'));
    mount('/customer/messages/c1');
    await waitFor(() => expect(supportApi.markNotificationRead).toHaveBeenCalledWith('n1'));
    expect(screen.getByText('Conversation ref · c1').closest('a')?.querySelector('.message-unread-dot')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Messages' }).querySelector('.message-unread-dot')).toBeInTheDocument();
  });
});
