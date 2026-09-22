import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { supportApi } from '../../api/support';
import type { SearchResult } from '../../types/api';
import { ServiceDetailModal } from './ServiceDetailModal';

vi.mock('../../api/support', () => ({
  supportApi: {
    createConversation: vi.fn(),
    sendMessage: vi.fn(),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const service: SearchResult = {
  serviceId: 'service-1',
  title: 'Emergency electrician',
  description: 'Emergency electrical support.',
  priceMinor: 15000,
  currency: 'TRY',
  categoryId: 'category-1',
  categoryName: 'Electrician',
  providerId: 'provider-1',
  businessName: 'Istanbul Home Services',
  ratingAverage: 0,
  ratingCount: 0,
  verificationStatus: 'unverified',
  distanceKm: null,
  createdAt: '2026-09-13T00:00:00.000Z',
};

describe('ServiceDetailModal', () => {
  it('links to the public provider profile', () => {
    render(<MemoryRouter><ServiceDetailModal service={service} locations={[]} locationsStatus="success" onClose={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'View profile' })).toHaveAttribute('href', '/providers/provider-1');
  });

  it('marks its English content as English even though it renders outside the page', () => {
    render(<MemoryRouter><ServiceDetailModal service={service} locations={[]} locationsStatus="success" onClose={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole('dialog').closest('[lang]')).toHaveAttribute('lang', 'en');
  });

  it('creates a conversation and sends the first message', async () => {
    vi.mocked(supportApi.createConversation).mockResolvedValue({
      conversation: {
        id: 'conversation-1', customerId: 'customer-1', providerId: 'provider-1',
        serviceRequestId: null, bookingId: null, createdAt: '', updatedAt: '',
      },
    });
    vi.mocked(supportApi.sendMessage).mockResolvedValue({
      message: {
        id: 'message-1', conversationId: 'conversation-1', senderId: 'customer-1',
        body: 'Is tomorrow available?', sentAt: '', readAt: null,
      },
    });
    const user = userEvent.setup();
    render(<MemoryRouter><ServiceDetailModal service={service} locations={[]} locationsStatus="success" onClose={vi.fn()} /></MemoryRouter>);

    await user.click(screen.getByRole('button', { name: 'Message' }));
    await user.type(screen.getByPlaceholderText(/Hi Istanbul Home Services/), 'Is tomorrow available?');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    expect(supportApi.createConversation).toHaveBeenCalledWith('provider-1');
    expect(supportApi.sendMessage).toHaveBeenCalledWith('conversation-1', 'Is tomorrow available?');
    expect(await screen.findByRole('heading', { name: 'Conversation started' })).toBeInTheDocument();
  });
});
