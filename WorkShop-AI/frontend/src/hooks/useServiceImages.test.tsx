import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { providerApi } from '../api/provider';
import type { PortfolioItem } from '../types/api';
import { useServiceImages } from './useServiceImages';

vi.mock('../api/provider', () => ({ providerApi: { listPortfolio: vi.fn() } }));

beforeEach(() => vi.resetAllMocks());

it('selects only a public portfolio image linked to the requested service', async () => {
  vi.mocked(providerApi.listPortfolio).mockResolvedValue({
    items: [
      { serviceId: 'other-service', mediaType: 'image', mediaUrl: '/other.jpg' },
      { serviceId: 'service-1', mediaType: 'image', mediaUrl: '/full.jpg', thumbnailUrl: '/thumb.jpg' },
    ] as PortfolioItem[],
    pagination: { page: 1, limit: 50, total: 2, totalPages: 1 },
  });

  const { result } = renderHook(() => useServiceImages([{ providerId: 'provider-1', serviceId: 'service-1' }]));
  await waitFor(() => expect(result.current.get('service-1')).toBe('/thumb.jpg'));
  expect(result.current.has('other-service')).toBe(false);
});
