import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { supportApi } from '../../api/support';
import i18n from '../../i18n';
import type { SearchResult } from '../../types/api';
import { ServiceDetailModal } from './ServiceDetailModal';

vi.mock('../../api/support', () => ({
  supportApi: {
    createConversation: vi.fn(),
    sendMessage: vi.fn(),
  },
}));

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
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

  it('opens a conversation page without creating or sending anything', async () => {
    const user = userEvent.setup();
    function Location() { return <p data-testid="location">{useLocation().pathname}{useLocation().search}</p>; }
    render(<MemoryRouter><ServiceDetailModal service={service} locations={[]} locationsStatus="success" onClose={vi.fn()} /><Location /></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'Message' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/customer/messages/new?providerId=provider-1');
    expect(supportApi.createConversation).not.toHaveBeenCalled();
    expect(supportApi.sendMessage).not.toHaveBeenCalled();
  });

  it('shows the dialog in Turkish when Turkish is selected', async () => {
    await i18n.changeLanguage('tr');
    render(<MemoryRouter><ServiceDetailModal service={service} locations={[]} locationsStatus="success" onClose={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Teklif İste' })).toBeInTheDocument();
    expect(screen.getByText('Henüz değerlendirme yok')).toBeInTheDocument();
  });
});
