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
  it('retries only failed attachments after a language switch without creating another request', async () => {
    const user = userEvent.setup();
    const requestId = '44444444-4444-4444-8444-444444444444';
    const location: Location = {
      id: '33333333-3333-4333-8333-333333333333', countryCode: 'TR', city: 'Istanbul', district: 'Kadıköy',
      address: null, latitude: 41, longitude: 29,
    };
    const first = new File(['first video'], 'tap.mp4', { type: 'video/mp4' });
    const second = new File(['second video'], 'sink.mp4', { type: 'video/mp4' });
    const uploaded = (file: File) => ({ attachment: {
      id: file === first ? '55555555-5555-4555-8555-555555555555' : '66666666-6666-4666-8666-666666666666',
      serviceRequestId: requestId, originalFilename: file.name, mimeType: 'video/mp4' as const,
      sizeBytes: file.size, createdAt: '2035-01-01T00:00:00Z', downloadPath: `/attachments/${file.name}`,
    } });
    vi.mocked(locationSuggestionsApi.list).mockResolvedValue({ suggestions: [{
      placeId: 'external-location-1', label: 'Kadıköy, Istanbul', mainText: 'Kadıköy', secondaryText: 'Istanbul',
      latitude: 41, longitude: 29, resultType: 'suburb', selectionToken: 'selection-token-1',
    }] });
    vi.mocked(locationsApi.resolve).mockResolvedValue({ location, created: false });
    vi.mocked(serviceRequestsApi.create).mockResolvedValue({
      serviceRequest: { id: requestId },
    } as Awaited<ReturnType<typeof serviceRequestsApi.create>>);
    vi.mocked(serviceRequestsApi.uploadAttachment)
      .mockResolvedValueOnce(uploaded(first))
      .mockRejectedValueOnce(new ApiError('Upload failed', 500, 'INTERNAL_SERVER_ERROR', undefined))
      .mockResolvedValueOnce(uploaded(second));
    function LocationPath() { return <output data-testid="request-path">{useLocation().pathname}</output>; }
    render(<MemoryRouter><ServiceDetailModal service={service} locations={[]} locationsStatus="success" onClose={vi.fn()} initialStep="booking" /><LocationPath /></MemoryRouter>);

    await user.type(screen.getByLabelText('Preferred date'), '2035-01-10');
    await user.click(screen.getByRole('radio', { name: '09:00–12:00' }));
    await user.type(screen.getByRole('combobox', { name: 'Service location' }), 'Kadıköy');
    await user.click(await screen.findByRole('button', { name: 'Kadıköy Istanbul' }));
    await vi.waitFor(() => expect(locationsApi.resolve).toHaveBeenCalledTimes(1));
    await user.upload(screen.getByLabelText('Choose site photos or video'), [first, second]);
    await user.click(screen.getByRole('button', { name: 'Continue to Review' }));
    expect(serviceRequestsApi.create).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Submit Request' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Your request was submitted, but one or more attachments could not be uploaded.');
    expect(serviceRequestsApi.create).toHaveBeenCalledTimes(1);
    expect(vi.mocked(serviceRequestsApi.uploadAttachment).mock.calls).toEqual([[requestId, first], [requestId, second]]);
    await act(() => i18n.changeLanguage('tr'));
    expect(screen.getByRole('alert')).toHaveTextContent('Talebiniz gönderildi ancak bir veya daha fazla ek yüklenemedi.');
    expect(screen.getByText('tap.mp4, sink.mp4')).toBeInTheDocument();
    expect(serviceRequestsApi.create).toHaveBeenCalledTimes(1);
    expect(serviceRequestsApi.uploadAttachment).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: 'Gönderimi yeniden dene' }));
    await vi.waitFor(() => expect(screen.getByTestId('request-path')).toHaveTextContent(`/customer/requests/${requestId}`));
    expect(serviceRequestsApi.create).toHaveBeenCalledTimes(1);
    expect(vi.mocked(serviceRequestsApi.uploadAttachment).mock.calls).toEqual([[requestId, first], [requestId, second], [requestId, second]]);
    expect(serviceRequestsApi.create).toHaveBeenCalledWith(expect.objectContaining({
      locationId: location.id, providerId: service.providerId, serviceId: service.serviceId, submissionId: expect.any(String),
    }));
  });
});
