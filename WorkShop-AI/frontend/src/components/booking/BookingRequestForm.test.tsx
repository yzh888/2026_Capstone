import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import type { Location } from '../../types/api';
import type { ServicePresentation } from '../../types/servicePresentation';
import { BookingRequestForm, type BookingRequestDraft } from './BookingRequestForm';

const service: ServicePresentation = {
  serviceId: 'service-1', providerId: 'provider-1', title: 'Emergency electrician', businessName: 'Istanbul Home Services',
  categoryId: 'category-1', categoryName: 'Electrician', currency: 'TRY', priceMinor: 15000,
  ratingAverage: null, ratingCount: 0,
};
const locations: Location[] = [{ id: 'loc-1', countryCode: 'TR', city: 'Istanbul', district: 'Kadikoy', address: null, latitude: null, longitude: null }];
const draft: BookingRequestDraft = {
  serviceId: 'service-1', providerId: 'provider-1', preferredDate: '2035-01-10',
  preferredWindow: '09:00', locationId: 'loc-1', urgency: 'normal', attachments: [],
};

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

it('keeps the optimized time-window form while translating its labels', async () => {
  render(
    <BookingRequestForm
      service={service}
      draft={draft}
      locationValue={{
        placeId: 'external-location-1',
        label: 'Kadikoy, Istanbul',
        latitude: 41,
        longitude: 29,
      }}
      resolvedLocation={locations[0]}
      resolvingLocation={false}
      locationResolveError=""
      headingId="h"
      onDraftChange={vi.fn()}
      onLocationChange={vi.fn()}
      onLocationSelect={vi.fn()}
      onBack={vi.fn()}
      onContinue={vi.fn()}
    />,
  );
  expect(screen.getByRole('group', { name: 'Preferred time window' })).toBeInTheDocument();
  expect(screen.queryByLabelText(/Minimum budget/)).not.toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByRole('group', { name: 'Tercih edilen zaman aralığı' })).toBeInTheDocument();
  expect(screen.getByText('Hizmet konumu')).toBeInTheDocument();
});

it('continues when the local date, time window and location are valid', () => {
  const onContinue = vi.fn();
  render(
    <BookingRequestForm
      service={service}
      draft={draft}
      locationValue={{
        placeId: 'external-location-1',
        label: 'Kadikoy, Istanbul',
        latitude: 41,
        longitude: 29,
      }}
      resolvedLocation={locations[0]}
      resolvingLocation={false}
      locationResolveError=""
      headingId="h"
      onDraftChange={vi.fn()}
      onLocationChange={vi.fn()}
      onLocationSelect={vi.fn()}
      onBack={vi.fn()}
      onContinue={onContinue}
    />,
  );
  fireEvent.submit(screen.getByRole('button', { name: 'Continue to Review' }).closest('form')!);
  expect(onContinue).toHaveBeenCalledTimes(1);
});
