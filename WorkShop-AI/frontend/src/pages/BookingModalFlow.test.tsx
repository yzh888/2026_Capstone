import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CustomerRequestDetailPage } from './CustomerRequestDetailPage';
import { NewBookingPage } from './NewBookingPage';
import { serviceRequestsApi } from '../api/serviceRequests';
import { bookingsApi } from '../api/bookings';
import { Modal } from '../components/Modal';
import { ApiError } from '../api/client';
import { supportApi } from '../api/support';
import i18n from '../i18n';
import type { Quote, ServiceRequest, ProviderProfile, Location, Booking, Conversation } from '../types/api';
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'c' } }) }));
vi.mock('../components/messages/RequestConversations', () => ({ RequestConversations: () => null }));
vi.mock('../api/categories', () => ({ categoriesApi: { list: async () => ({ categories: [] }) } }));
vi.mock('../api/locations', () => ({ locationsApi: { list: async () => ({ locations: [] }) } }));
vi.mock('../api/provider', () => ({ providerApi: { getPublic: async () => ({ provider: { id: 'p', businessName: 'Real Provider' } }) } }));
vi.mock('../api/serviceRequests', () => ({ serviceRequestsApi: { get: vi.fn(), listQuotes: vi.fn(), acceptQuote: vi.fn(), rejectQuote: vi.fn() } }));
vi.mock('../api/support', () => ({ supportApi: { listAll: vi.fn(), createConversation: vi.fn() } }));
vi.mock('../api/bookings', () => ({ bookingsApi: { quote: vi.fn(), request: vi.fn(), provider: vi.fn(), locations: vi.fn(), all: vi.fn(), create: vi.fn() } }));
const request = { id: 'r', customerId: 'c', rawQuery: 'Electrical work', status: 'quoted', locationId: 'l', location: { id: 'l', city: 'Sydney', district: 'Burwood', address: '1 Test Street, Burwood NSW' }, preferredStartAt: '2035-01-10T00:00:00Z', preferredEndAt: '2035-01-10T01:00:00Z' } as ServiceRequest;
const pending = { id: 'q', serviceRequestId: 'r', providerId: 'p', amountMinor: 18000, currency: 'AUD', status: 'pending', expiresAt: null } as Quote;
const accepted = { ...pending, status: 'accepted' } as Quote;
beforeEach(() => {
  vi.resetAllMocks(); sessionStorage.clear();
  vi.mocked(serviceRequestsApi.get).mockResolvedValue({ serviceRequest: request });
  vi.mocked(serviceRequestsApi.listQuotes).mockResolvedValue({ quotes: [pending], pagination: { page: 1, limit: 100, total: 1, totalPages: 1 } });
  vi.mocked(bookingsApi.quote).mockResolvedValue({ quote: accepted });
  vi.mocked(bookingsApi.request).mockResolvedValue({ serviceRequest: request });
  vi.mocked(bookingsApi.provider).mockResolvedValue({ provider: { id: 'p', businessName: 'Real Provider' } as ProviderProfile });
  vi.mocked(bookingsApi.locations).mockResolvedValue([{ id: 'l', city: 'Sydney', district: 'Burwood' } as Location]);
  vi.mocked(bookingsApi.all).mockResolvedValue([]);
  vi.mocked(supportApi.listAll).mockResolvedValue([]);
  vi.mocked(supportApi.createConversation).mockResolvedValue({ conversation: { id: 'conversation-new' } as never });
});
afterEach(async () => { cleanup(); await i18n.changeLanguage('en'); });
function Navigation() { const navigate = useNavigate(); return <button onClick={() => navigate(-1)}>Browser back</button>; }
function MessageDestination() { return <p>Message destination: {useLocation().pathname}</p>; }
function mount(path = '/customer/requests/r', state?: unknown) {
  return render(<MemoryRouter initialEntries={[{ pathname: path.split('?')[0], search: path.includes('?') ? `?${path.split('?')[1]}` : '', state }]}><Navigation /><Routes><Route path="/customer/requests/r" element={<CustomerRequestDetailPage />} /><Route path="/customer/bookings/new" element={<NewBookingPage />} /><Route path="/customer/bookings/:id" element={<p>Saved booking details</p>} /><Route path="/customer/messages/:id" element={<MessageDestination />} /><Route path="/customer/requests" element={<p>My requests fallback</p>} /></Routes></MemoryRouter>);
}
it('does not load conversations until the customer clicks Message', async () => {
  mount();
  await screen.findByRole('button', { name: 'Message' });
  expect(supportApi.listAll).not.toHaveBeenCalled();
});
it('reuses an existing request conversation from a quote card', async () => {
  vi.mocked(supportApi.listAll).mockResolvedValue([{ id: 'existing', customerId: 'c', providerId: 'p', serviceRequestId: 'r', bookingId: null } as never]);
  mount();
  await userEvent.click(await screen.findByRole('button', { name: 'Message' }));
  expect(await screen.findByText('Message destination: /customer/messages/existing')).toBeInTheDocument();
  expect(supportApi.createConversation).not.toHaveBeenCalled();
});
it('creates a missing request conversation once, then opens it', async () => {
  let resolve!: (value: { conversation: Conversation }) => void;
  vi.mocked(supportApi.createConversation).mockReturnValue(new Promise((done) => { resolve = done; }));
  mount();
  const message = await screen.findByRole('button', { name: 'Message' });
  await userEvent.dblClick(message);
  await waitFor(() => expect(supportApi.listAll).toHaveBeenCalledTimes(1));
  expect(supportApi.createConversation).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Opening…' })).toBeDisabled();
  await act(async () => resolve({ conversation: { id: 'created' } as Conversation }));
  expect(await screen.findByText('Message destination: /customer/messages/created')).toBeInTheDocument();
});
it('keeps the quote page open and offers a retry when opening messages fails', async () => {
  vi.mocked(supportApi.listAll).mockRejectedValue(new ApiError('Network unavailable', null, 'NETWORK_ERROR', undefined));
  mount();
  await userEvent.click(await screen.findByRole('button', { name: 'Message' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Network unavailable');
  expect(screen.getByRole('button', { name: 'Try messaging again' })).toBeEnabled();
});
it('waits for successful acceptance, replaces the decision with booking modal, and skips redundant request reload', async () => {
  let resolve!: (value: { quote: Quote }) => void;
  vi.mocked(serviceRequestsApi.acceptQuote).mockReturnValue(new Promise(r => { resolve = r; }));
  mount(); await userEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  await userEvent.dblClick(screen.getByRole('button', { name: 'Accept Quote' }));
  expect(serviceRequestsApi.acceptQuote).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog', { name: 'Review your booking' })).not.toBeInTheDocument();
  await act(async () => resolve({ quote: accepted }));
  await screen.findByRole('button', { name: 'Submit Booking' });
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.getByRole('dialog', { name: 'Review your booking' })).toBeInTheDocument();
  expect(serviceRequestsApi.get).toHaveBeenCalledTimes(1);
  expect(bookingsApi.quote).toHaveBeenCalledTimes(1);
  expect(bookingsApi.all).toHaveBeenCalledTimes(1);
  expect(bookingsApi.create).not.toHaveBeenCalled();
});
it('keeps failed acceptance in the decision dialog without loading booking data', async () => {
  vi.mocked(serviceRequestsApi.acceptQuote).mockRejectedValue(new ApiError('Unable to accept', 409, 'CONFLICT', undefined));
  mount(); await userEvent.click(await screen.findByRole('button', { name: 'Accept' }));
  await userEvent.click(screen.getByRole('button', { name: 'Accept Quote' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('dialog', { name: 'Accept this quote?' })).toBeInTheDocument();
  expect(bookingsApi.quote).not.toHaveBeenCalled();
});
it('closes without mutation, restores edits through Continue booking, and ignores backdrop clicks', async () => {
  vi.mocked(serviceRequestsApi.listQuotes).mockResolvedValue({ quotes: [accepted], pagination: { page: 1, limit: 100, total: 1, totalPages: 1 } });
  mount('/customer/bookings/new?quoteId=q');
  await screen.findByRole('button', { name: 'Submit Booking' });
  fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '2035-02-10T10:00' } });
  fireEvent.mouseDown(screen.getByRole('dialog').parentElement!);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  expect(await screen.findByRole('link', { name: 'Continue booking' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('link', { name: 'Continue booking' }));
  await screen.findByRole('button', { name: 'Submit Booking' });
  expect(screen.getByLabelText('Start time')).toHaveValue('2035-02-10T10:00');
  expect(bookingsApi.create).not.toHaveBeenCalled();
  expect(serviceRequestsApi.acceptQuote).not.toHaveBeenCalled();
});
it('does not force the modal open when visiting an already accepted quote', async () => {
  vi.mocked(serviceRequestsApi.listQuotes).mockResolvedValue({ quotes: [accepted], pagination: { page: 1, limit: 100, total: 1, totalPages: 1 } });
  mount(); await screen.findByRole('link', { name: 'Continue booking' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(bookingsApi.create).not.toHaveBeenCalled();
});
it('shows field errors without sending requests and guards close while submitting', async () => {
  let resolve!: (value: { booking: Booking }) => void;
  vi.mocked(bookingsApi.create).mockReturnValue(new Promise(r => { resolve = r; }));
  mount('/customer/bookings/new?quoteId=q');
  await screen.findByRole('button', { name: 'Submit Booking' });
  fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '2000-01-01T12:00' } });
  await userEvent.click(screen.getByRole('button', { name: 'Submit Booking' }));
  expect(screen.getByLabelText('Start time')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByLabelText('Start time')).toHaveAccessibleDescription('Start time must be in the future.');
  expect(bookingsApi.quote).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '2035-01-01T12:00' } });
  await userEvent.click(screen.getByRole('button', { name: 'Submit Booking' }));
  await waitFor(() => expect(bookingsApi.create).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Close dialog' })).toBeDisabled();
  await userEvent.keyboard('{Escape}');
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  await act(async () => resolve({ booking: { id: 'b' } as Booking }));
  await screen.findByText('Saved booking details');
});
it('ignores a draft belonging to a different account', async () => {
  mount('/customer/bookings/new?quoteId=q', { bookingDraft: { userId: 'other', quoteId: 'q', start: '2040-01-01T12:00', end: '', locationId: 'private' } });
  await screen.findByRole('button', { name: 'Submit Booking' });
  expect(screen.getByLabelText('Start time')).not.toHaveValue('2040-01-01T12:00');
  expect(screen.getByLabelText('Service location')).toHaveValue('1 Test Street, Burwood NSW');
  expect(screen.getByLabelText('Service location')).toHaveAttribute('readonly');
});
it('keeps the confirmed request location when restoring this account booking draft', async () => {
  vi.mocked(bookingsApi.locations).mockResolvedValue([]);
  mount('/customer/bookings/new?quoteId=q', { bookingDraft: { userId: 'c', quoteId: 'q', start: '2040-01-01T12:00', end: '2040-01-01T13:00', locationId: 'private' } });
  await screen.findByRole('button', { name: 'Submit Booking' });
  expect(screen.getByLabelText('Service location')).toHaveValue('1 Test Street, Burwood NSW');
  expect(screen.getByLabelText('Service location')).toHaveAttribute('readonly');
});
it('locks a confirmed quote window, ignores saved draft times and sends the original quote ISO values', async () => {
  const startsAt = '2035-01-10T15:00:37.123+11:00', endsAt = '2035-01-10T18:00:52.456+11:00';
  vi.mocked(bookingsApi.quote).mockResolvedValue({ quote: { ...accepted, timeWindowConfirmed: true, outsideAvailabilityConfirmed: true, proposedStartAt: startsAt, proposedEndAt: endsAt } });
  vi.mocked(bookingsApi.create).mockResolvedValue({ booking: { id: 'saved' } as Booking });
  mount('/customer/bookings/new?quoteId=q', { bookingDraft: { userId: 'c', quoteId: 'q', start: '2040-01-01T12:00', end: '2040-01-01T13:00', locationId: 'l' } });
  const submit = await screen.findByRole('button', { name: 'Submit Booking' });
  expect(screen.getByLabelText('Start time')).toBeDisabled();
  expect(screen.getByLabelText('End time')).toBeDisabled();
  expect(screen.getByLabelText('Start time')).not.toHaveValue('2040-01-01T12:00');
  expect(screen.getByText('These times are fixed by your accepted quote and will be used for this booking.')).toBeInTheDocument();
  await userEvent.click(submit);
  await waitFor(() => expect(bookingsApi.create).toHaveBeenCalledWith({ quoteId: 'q', locationId: 'l', startsAt, endsAt }));
  expect(await screen.findByText('Saved booking details')).toBeInTheDocument();
});
it('keeps a legacy quote editable and retains its matching saved draft times', async () => {
  vi.mocked(bookingsApi.quote).mockResolvedValue({ quote: { ...accepted, timeWindowConfirmed: false } });
  mount('/customer/bookings/new?quoteId=q', { bookingDraft: { userId: 'c', quoteId: 'q', start: '2040-01-01T12:00', end: '2040-01-01T13:00', locationId: 'l' } });
  await screen.findByRole('button', { name: 'Submit Booking' });
  expect(screen.getByLabelText('Start time')).toBeEnabled();
  expect(screen.getByLabelText('End time')).toBeEnabled();
  expect(screen.getByLabelText('Start time')).toHaveValue('2040-01-01T12:00');
  expect(screen.queryByText('These times are fixed by your accepted quote and will be used for this booking.')).not.toBeInTheDocument();
});
it.each([
  ['en', 'BOOKING_CONFLICT', true], ['en', 'PROVIDER_UNAVAILABLE', true],
  ['tr', 'BOOKING_CONFLICT', true], ['tr', 'PROVIDER_UNAVAILABLE', true],
  ['en', 'BOOKING_CONFLICT', false], ['en', 'PROVIDER_UNAVAILABLE', false],
  ['tr', 'BOOKING_CONFLICT', false], ['tr', 'PROVIDER_UNAVAILABLE', false],
] as const)('shows the right %s recovery for %s with fixed time %s and preserves the time', async (language, code, fixed) => {
  await i18n.changeLanguage(language);
  const startsAt = '2035-01-10T15:00:37.123+11:00', endsAt = '2035-01-10T18:00:52.456+11:00';
  vi.mocked(bookingsApi.quote).mockResolvedValue({ quote: { ...accepted, timeWindowConfirmed: fixed, proposedStartAt: startsAt, proposedEndAt: endsAt } });
  vi.mocked(bookingsApi.create).mockRejectedValue(new ApiError('Schedule unavailable', 409, code, undefined));
  mount('/customer/bookings/new?quoteId=q');
  const submitName = i18n.t('bookings.confirmModal.submit');
  const startName = i18n.t('bookings.confirmModal.startTime'), endName = i18n.t('bookings.confirmModal.endTime');
  const submit = await screen.findByRole('button', { name: submitName });
  const oldStart = (screen.getByLabelText(startName) as HTMLInputElement).value;
  const oldEnd = (screen.getByLabelText(endName) as HTMLInputElement).value;
  await userEvent.click(submit);
  const message = i18n.t(fixed ? 'bookings.errors.fixedTimeUnavailable' : `bookings.errors.${code}`);
  expect(await screen.findByText(message)).toBeInTheDocument();
  await screen.findByRole('button', { name: submitName });
  expect(screen.getByLabelText(startName)).toHaveValue(oldStart);
  expect(screen.getByLabelText(endName)).toHaveValue(oldEnd);
  if (fixed) {
    expect(screen.getByLabelText(startName)).toBeDisabled();
    expect(screen.getByLabelText(endName)).toBeDisabled();
    expect(screen.queryByText(i18n.t(`bookings.errors.${code}`))).not.toBeInTheDocument();
    expect(bookingsApi.create).toHaveBeenCalledWith({ quoteId: 'q', locationId: 'l', startsAt, endsAt });
  } else {
    expect(screen.getByLabelText(startName)).toBeEnabled();
    expect(screen.getByLabelText(endName)).toBeEnabled();
  }
  expect(bookingsApi.create).toHaveBeenCalledTimes(1);
});
it('traps focus, locks background scroll, and restores focus after ordinary close', async () => {
  const close = vi.fn();
  const trigger = document.createElement('button'); document.body.appendChild(trigger); trigger.focus();
  const rendered = render(<Modal title="Test dialog" onClose={close} footer={<button>Last action</button>}><input aria-label="Example" /></Modal>);
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveFocus();
  expect(document.body.style.overflow).toBe('hidden');
  expect(rendered.container.inert).toBe(true);
  const first = within(dialog).getByRole('button', { name: 'Close dialog' });
  first.focus(); await userEvent.tab({ shift: true }); expect(screen.getByRole('button', { name: 'Last action' })).toHaveFocus();
  await userEvent.tab(); expect(first).toHaveFocus();
  await userEvent.keyboard('{Escape}'); expect(close).toHaveBeenCalledTimes(1);
  rendered.unmount(); await waitFor(() => expect(trigger).toHaveFocus());
  expect(document.body.style.overflow).not.toBe('hidden'); trigger.remove();
});
it('uses a clear fallback for an invalid direct route', async () => {
  mount('/customer/bookings/new'); await screen.findByText('Choose an accepted quote from My Requests.');
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByText('My requests fallback'); expect(bookingsApi.create).not.toHaveBeenCalled();
});
it('shows a decline note without a preset code exactly as stored in either language', async () => {
  // The provider chose Other and typed words that match a preset.
  vi.mocked(serviceRequestsApi.get).mockResolvedValue({ serviceRequest: { ...request, status: 'closed', providerResponseStatus: 'declined', providerResponseNote: 'Outside my service area' } });
  vi.mocked(serviceRequestsApi.listQuotes).mockResolvedValue({ quotes: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } });
  mount();
  expect(await screen.findByText('Outside my service area')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Outside my service area')).toBeInTheDocument();
  expect(screen.queryByText('Hizmet bölgemin dışında')).not.toBeInTheDocument();
  expect(serviceRequestsApi.get).toHaveBeenCalledTimes(1);
});
it('shows a preset decline reason code in the reader language', async () => {
  vi.mocked(serviceRequestsApi.get).mockResolvedValue({ serviceRequest: { ...request, status: 'closed', providerResponseStatus: 'declined', providerResponseReason: 'unavailable_time', providerResponseNote: 'Unavailable at requested time' } });
  vi.mocked(serviceRequestsApi.listQuotes).mockResolvedValue({ quotes: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } });
  mount();
  expect(await screen.findByText('Unavailable at requested time')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('İstenen zamanda uygun değilim')).toBeInTheDocument();
  expect(serviceRequestsApi.get).toHaveBeenCalledTimes(1);
});
