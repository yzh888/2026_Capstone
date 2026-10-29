import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { supportApi } from '../../api/support';
import { ApiError } from '../../api/client';
import { serviceRequestsApi } from '../../api/serviceRequests';
import { locationsApi } from '../../api/locations';
import { locationSuggestionsApi } from '../../api/locationSuggestions';

import i18n from '../../i18n';
import type { Location, SearchResult } from '../../types/api';
import { ServiceDetailModal } from './ServiceDetailModal';

vi.mock('../../api/serviceRequests', () => ({ serviceRequestsApi: { create: vi.fn(), uploadAttachment: vi.fn() } }));
vi.mock('../../api/support', () => ({
  supportApi: {
    createConversation: vi.fn(),
    sendMessage: vi.fn(),
  },
}));
vi.mock('../../api/locations', () => ({
  locationsApi: {
    list: vi.fn(),
    resolve: vi.fn(),
  },
}));

vi.mock('../../api/locationSuggestions', () => ({
  locationSuggestionsApi: {
    list: vi.fn(),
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

  it('shows category names and decimals in the selected language', async () => {
    const rated = { ...service, categoryName: 'Cleaning', ratingAverage: 4.5, ratingCount: 2, distanceKm: 2.5 };
    render(<MemoryRouter><ServiceDetailModal service={rated} locations={[]} locationsStatus="success" onClose={vi.fn()} /></MemoryRouter>);
    expect(screen.getAllByText('Cleaning').length).toBeGreaterThan(0);
    expect(screen.getByText('4.5 (2 reviews)', { exact: false })).toBeInTheDocument();

    await act(() => i18n.changeLanguage('tr'));

    expect(screen.getAllByText('Temizlik').length).toBeGreaterThan(0);
    expect(screen.queryByText('Cleaning')).not.toBeInTheDocument();
    expect(screen.getByText('4,5 (2 değerlendirme)', { exact: false })).toBeInTheDocument();
    expect(screen.getAllByText('2,5 km uzaklıkta').length).toBeGreaterThan(0);
  });

  it('shows a failed submission in the current language without sending it again', async () => {
    const user = userEvent.setup();
    const locations: Location[] = [{
      id: 'location-1',
      countryCode: 'TR',
      city: 'Istanbul',
      district: 'Kadıköy',
      address: null,
      latitude: 41,
      longitude: 29,
    }];

    vi.mocked(locationSuggestionsApi.list).mockResolvedValue({
      suggestions: [{
        placeId: 'external-location-1',
        label: 'Kadıköy, Istanbul',
        mainText: 'Kadıköy',
        secondaryText: 'Istanbul',
        latitude: 41,
        longitude: 29,
        resultType: 'suburb',
        selectionToken: 'selection-token-1',
      }],
    });

    vi.mocked(locationsApi.resolve).mockResolvedValue({
      location: locations[0],
      created: false,
    });

    vi.mocked(serviceRequestsApi.create).mockRejectedValue(new ApiError('Service request creation failed.', 500, 'INTERNAL_SERVER_ERROR', undefined));
    render(<MemoryRouter><ServiceDetailModal service={service} locations={locations} locationsStatus="success" onClose={vi.fn()} initialStep="booking" /></MemoryRouter>);

    await user.type(screen.getByLabelText('Preferred date'), '2035-01-10');
    await user.click(screen.getByRole('radio', { name: '09:00–12:00' }));
    const locationInput = screen.getByRole('combobox', {
      name: 'Service location',
    });

    await user.type(locationInput, 'Kadıköy');

    await user.click(
      await screen.findByRole('button', {
        name: 'Kadıköy Istanbul',
      }),
    );

    await vi.waitFor(() => {
      expect(locationsApi.resolve).toHaveBeenCalledWith(
        'selection-token-1',
        expect.any(AbortSignal),
      );
    });
    await user.click(screen.getByRole('button', { name: 'Continue to Review' }));
    await user.click(screen.getByRole('button', { name: 'Submit Request' }));

    // A 500 leaves the result unconfirmed, so the message also asks for an unchanged retry.
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Service request creation failed\. The creation result is unconfirmed\./);
    await act(() => i18n.changeLanguage('tr'));
    expect(screen.getByRole('alert')).toHaveTextContent(/^Beklenmeyen bir hata oluştu\. Oluşturma sonucu doğrulanamadı\./);
    expect(screen.queryByText(/Service request creation failed/)).not.toBeInTheDocument();
    expect(serviceRequestsApi.create).toHaveBeenCalledTimes(1);
    expect(serviceRequestsApi.create).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'location-1',
      }),
    );
  });
});
