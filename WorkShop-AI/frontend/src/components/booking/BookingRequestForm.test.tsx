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
  serviceId: 'service-1', providerId: 'provider-1', rawQuery: 'Fix the lights', preferredDate: '2035-01-10',
  preferredStartTime: '09:00', preferredEndTime: '11:00', locationId: 'loc-1', description: '', urgency: 'normal',
  budgetMin: '', budgetMax: '', attachments: [],
};

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

it('blocks non-numeric budget text with a translated message instead of treating it as empty', async () => {
  const onContinue = vi.fn();
  render(<BookingRequestForm service={service} locations={locations} locationsStatus="success" draft={draft} headingId="h" onDraftChange={vi.fn()} onBack={vi.fn()} onContinue={onContinue} />);
  const minimum = screen.getByLabelText(/Minimum budget/);
  // jsdom cannot type invalid text into a number field, so mark it as the browser would.
  Object.defineProperty(minimum, 'validity', { value: { badInput: true } });

  fireEvent.submit(minimum.closest('form')!);

  expect(onContinue).not.toHaveBeenCalled();
  expect(minimum).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByText('Enter a positive amount with no more than 2 decimal places.')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('En fazla 2 ondalık basamaklı pozitif bir tutar girin.')).toBeInTheDocument();
  expect(minimum).toHaveAttribute('aria-invalid', 'true');
});

it('continues when the optional budget fields are left empty', () => {
  const onContinue = vi.fn();
  render(<BookingRequestForm service={service} locations={locations} locationsStatus="success" draft={draft} headingId="h" onDraftChange={vi.fn()} onBack={vi.fn()} onContinue={onContinue} />);
  fireEvent.submit(screen.getByLabelText(/Minimum budget/).closest('form')!);
  expect(onContinue).toHaveBeenCalledTimes(1);
});
