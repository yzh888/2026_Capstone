import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { supportApi } from '../../api/support';
import { providerApi } from '../../api/provider';
import { ApiError } from '../../api/client';
import { RequestConversations } from './RequestConversations';
import type { Conversation, ProviderProfile } from '../../types/api';
import i18n from '../../i18n';
vi.mock('../../api/support', () => ({ supportApi: { listAll: vi.fn() } }));
vi.mock('../../api/provider', () => ({ providerApi: { getCurrent: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
const c: Conversation = { id: 'linked', customerId: 'customer', providerId: 'p1', serviceRequestId: 'r1', bookingId: null, createdAt: '', updatedAt: '' };
beforeEach(() => { vi.resetAllMocks(); vi.mocked(providerApi.getCurrent).mockResolvedValue({ provider: { id: 'p1' } as ProviderProfile }); });
afterEach(async () => { cleanup(); await i18n.changeLanguage('en'); });
it('only links exact request conversations for the authenticated provider, preserving duplicates', async () => {
  vi.mocked(supportApi.listAll).mockResolvedValue([c, { ...c, id: 'duplicate' }, { ...c, id: 'general', serviceRequestId: null }, { ...c, id: 'other-provider', providerId: 'p2' }, { ...c, id: 'other-request', serviceRequestId: 'r2' }]);
  render(<MemoryRouter><RequestConversations requestId="r1" asProvider /></MemoryRouter>);
  await screen.findByRole('link', { name: 'Open conversation · linked' });
  expect(screen.getAllByRole('link')).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'Open conversation · duplicat' })).toHaveAttribute('href', '/provider/messages/duplicate');
});
it('does not present query failure as a customer who has not started chatting', async () => {
  vi.mocked(supportApi.listAll).mockRejectedValue(new Error('Unable to load conversations'));
  render(<MemoryRouter><RequestConversations requestId="r1" asProvider /></MemoryRouter>);
  await screen.findByText('Unable to load conversations');
  expect(screen.queryByText(/has not started/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry conversations' })).toBeInTheDocument();
});
it('shows the empty state in Turkish', async () => {
  await i18n.changeLanguage('tr');
  vi.mocked(supportApi.listAll).mockResolvedValue([]);
  render(<MemoryRouter><RequestConversations requestId="r1" /></MemoryRouter>);
  await screen.findByText('Bu talebe bağlı konuşma yok.');
  expect(screen.getByRole('heading', { name: 'Özel konuşmalar' })).toBeInTheDocument();
});
it('shows a load failure in the newly selected language without reloading', async () => {
  vi.mocked(supportApi.listAll).mockRejectedValue(new ApiError('Request failed', 500, 'HTTP_ERROR', { code: 'HTTP_ERROR', message: 'Request failed' }));
  render(<MemoryRouter><RequestConversations requestId="r1" asProvider /></MemoryRouter>);
  await screen.findByText('Request failed');
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Sunucuda bir hata oluştu. Lütfen tekrar deneyin.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Konuşmaları yeniden dene' })).toBeInTheDocument();
  expect(supportApi.listAll).toHaveBeenCalledTimes(1);
});
