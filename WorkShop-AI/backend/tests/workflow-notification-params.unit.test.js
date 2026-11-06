jest.mock('../src/config/database', () => ({
  withTransaction: jest.fn((work) => work({ query: jest.fn() })),
}));
jest.mock('../src/repositories/marketplace.repository');
jest.mock('../src/repositories/provider.repository');
jest.mock('../src/repositories/support.repository');
jest.mock('../src/repositories/stripe-payment.repository');
jest.mock('../src/repositories/workflow.repository');
jest.mock('../src/services/booking-availability.service');
jest.mock('../src/services/interaction.service');
jest.mock('../src/realtime/publisher');

const marketplaceRepository = require('../src/repositories/marketplace.repository');
const providerRepository = require('../src/repositories/provider.repository');
const supportRepository = require('../src/repositories/support.repository');
const stripePaymentRepository = require('../src/repositories/stripe-payment.repository');
const workflowRepository = require('../src/repositories/workflow.repository');
const workflowService = require('../src/services/workflow.service');

const BOOKING_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const PROVIDER = { id: 'provider-1', userId: 'provider-user', operationalStatus: 'active' };

beforeEach(() => {
  marketplaceRepository.findLocationsByIds.mockResolvedValue([]);
  providerRepository.findProviderById.mockResolvedValue(PROVIDER);
  providerRepository.findProviderByUserId.mockResolvedValue(PROVIDER);
  supportRepository.createNotification.mockResolvedValue({ id: 'n1' });
  stripePaymentRepository.hasSucceededPayment.mockResolvedValue(true);
});

describe('booking status notifications', () => {
  test.each([
    ['confirmed', 'pending', 'Booking confirmed', 'Booking 0f8fad5b-d9cb-469f-a165-70867728950e is now confirmed.'],
    ['in_progress', 'confirmed', 'Booking in progress', 'Booking 0f8fad5b-d9cb-469f-a165-70867728950e is now in progress.'],
    ['completed', 'in_progress', 'Booking completed', 'Booking 0f8fad5b-d9cb-469f-a165-70867728950e is now completed.'],
  ])('stores the booking id and status as params for %s', async (status, from, title, body) => {
    const booking = {
      id: BOOKING_ID, status: from, customerId: 'customer-user', providerId: PROVIDER.id,
      startsAt: '2030-01-01T09:00:00Z', endsAt: '2030-01-01T10:00:00Z',
    };
    workflowRepository.findBookingById.mockResolvedValue(booking);
    workflowRepository.updateBookingStatus.mockResolvedValue({ ...booking, status });

    await workflowService.updateBooking(BOOKING_ID, 'provider-user', ['provider'], { status });

    expect(supportRepository.createNotification).toHaveBeenCalledTimes(1);
    expect(supportRepository.createNotification).toHaveBeenCalledWith('customer-user', {
      type: `booking_${status}`,
      title,
      body,
      metadata: { bookingId: BOOKING_ID, status, params: { bookingId: BOOKING_ID, status } },
    });
  });

  test('notifies the provider with params when the customer cancels', async () => {
    const booking = {
      id: BOOKING_ID, status: 'pending', customerId: 'customer-user', providerId: PROVIDER.id,
      startsAt: '2030-01-01T09:00:00Z', endsAt: '2030-01-01T10:00:00Z', serviceRequestId: 'request-1',
    };
    workflowRepository.findBookingById.mockResolvedValue(booking);
    workflowRepository.updateBookingStatus.mockResolvedValue({ ...booking, status: 'cancelled' });

    await workflowService.updateBooking(BOOKING_ID, 'customer-user', ['customer'], { status: 'cancelled' });

    expect(supportRepository.createNotification).toHaveBeenCalledWith('provider-user', {
      type: 'booking_cancelled',
      title: 'Booking cancelled',
      body: `Booking ${BOOKING_ID} is now cancelled.`,
      metadata: { bookingId: BOOKING_ID, status: 'cancelled', params: { bookingId: BOOKING_ID, status: 'cancelled' } },
    });
  });

  test('does not let the provider start an unpaid booking', async () => {
    const booking = {
      id: BOOKING_ID, status: 'confirmed', customerId: 'customer-user', providerId: PROVIDER.id,
      startsAt: '2030-01-01T09:00:00Z', endsAt: '2030-01-01T10:00:00Z',
    };
    workflowRepository.findBookingById.mockResolvedValue(booking);
    stripePaymentRepository.hasSucceededPayment.mockResolvedValue(false);

    await expect(workflowService.updateBooking(
      BOOKING_ID,
      'provider-user',
      ['provider'],
      { status: 'in_progress' },
    )).rejects.toMatchObject({ statusCode: 409, code: 'BOOKING_PAYMENT_REQUIRED' });

    expect(workflowRepository.updateBookingStatus).not.toHaveBeenCalled();
  });
});

describe('booking created notification', () => {
  test('marks the accepted-quote origin while keeping the stored text', async () => {
    const quote = { id: 'quote-1', status: 'accepted', providerId: PROVIDER.id, serviceRequestId: 'request-1', serviceId: 'service-1', amountMinor: 1000, currency: 'TRY' };
    workflowRepository.findQuoteById.mockResolvedValue(quote);
    workflowRepository.findServiceRequestById.mockResolvedValue({ id: 'request-1', customerId: 'customer-user' });
    providerRepository.lockProviderById.mockResolvedValue(PROVIDER);
    providerRepository.findPublicProviderById.mockResolvedValue(PROVIDER);
    marketplaceRepository.findLocationForUser.mockResolvedValue({ id: 'location-1' });
    marketplaceRepository.lockServiceById.mockResolvedValue({ id: 'service-1', adminRemovedAt: null });
    workflowRepository.createBooking.mockResolvedValue({ id: BOOKING_ID, providerId: PROVIDER.id });

    await workflowService.createBooking('customer-user', {
      quoteId: 'quote-1', locationId: 'location-1',
      startsAt: '2030-01-01T09:00:00Z', endsAt: '2030-01-01T10:00:00Z',
    });

    expect(supportRepository.createNotification).toHaveBeenCalledWith(
      'provider-user',
      {
        type: 'booking_created',
        title: 'New booking',
        body: 'A customer created a booking from your accepted quote.',
        metadata: { bookingId: BOOKING_ID, params: { origin: 'accepted_quote' } },
      },
      expect.anything(),
    );
    // Without a quoted time the provider still has to confirm the booking.
    expect(workflowRepository.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'pending' }),
      expect.anything(),
    );
  });

  test('confirms a booking at the quoted time straight away and says so', async () => {
    const quote = {
      id: 'quote-1', status: 'accepted', providerId: PROVIDER.id, serviceRequestId: 'request-1', serviceId: 'service-1',
      amountMinor: 1000, currency: 'TRY', timeWindowConfirmed: true,
      proposedStartAt: '2030-01-01T09:00:00Z', proposedEndAt: '2030-01-01T10:00:00Z',
    };
    workflowRepository.findQuoteById.mockResolvedValue(quote);
    workflowRepository.findServiceRequestById.mockResolvedValue({ id: 'request-1', customerId: 'customer-user' });
    providerRepository.lockProviderById.mockResolvedValue(PROVIDER);
    providerRepository.findPublicProviderById.mockResolvedValue(PROVIDER);
    marketplaceRepository.findLocationForUser.mockResolvedValue({ id: 'location-1' });
    marketplaceRepository.lockServiceById.mockResolvedValue({ id: 'service-1', adminRemovedAt: null });
    workflowRepository.createBooking.mockResolvedValue({ id: BOOKING_ID, providerId: PROVIDER.id, status: 'confirmed' });

    await workflowService.createBooking('customer-user', {
      quoteId: 'quote-1', locationId: 'location-1',
      // The same instants as the quote, written with an offset.
      startsAt: '2030-01-01T20:00:00+11:00', endsAt: '2030-01-01T21:00:00+11:00',
    });

    expect(workflowRepository.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'confirmed' }),
      expect.anything(),
    );
    expect(supportRepository.createNotification).toHaveBeenCalledWith(
      'provider-user',
      {
        type: 'booking_created',
        title: 'New booking',
        body: 'A customer booked your accepted quote at the quoted time. The booking is confirmed.',
        metadata: { bookingId: BOOKING_ID, params: { origin: 'accepted_quote_confirmed' } },
      },
      expect.anything(),
    );
  });
});

describe('customer cancellation grace period', () => {
  const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60 * 1000).toISOString();

  function confirmedBooking(createdAt) {
    // Starts in two hours, well inside the 24 hour cutoff.
    const startsAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    return {
      id: BOOKING_ID, status: 'confirmed', customerId: 'customer-user', providerId: PROVIDER.id, serviceRequestId: 'request-1',
      startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + 60 * 60 * 1000).toISOString(), createdAt,
    };
  }

  test('lets the customer cancel a confirmed booking inside the cutoff soon after booking', async () => {
    const booking = confirmedBooking(minutesAgo(10));
    workflowRepository.findBookingById.mockResolvedValue(booking);
    workflowRepository.updateBookingStatus.mockResolvedValue({ ...booking, status: 'cancelled' });

    const result = await workflowService.updateBooking(BOOKING_ID, 'customer-user', ['customer'], { status: 'cancelled' });

    expect(result.status).toBe('cancelled');
    expect(workflowRepository.updateBookingStatus).toHaveBeenCalledWith(BOOKING_ID, 'cancelled', expect.anything());
  });

  test('holds the customer to the cutoff once the grace period has ended', async () => {
    workflowRepository.findBookingById.mockResolvedValue(confirmedBooking(minutesAgo(61)));

    await expect(workflowService.updateBooking(BOOKING_ID, 'customer-user', ['customer'], { status: 'cancelled' }))
      .rejects.toMatchObject({ code: 'CANCELLATION_WINDOW_PASSED' });
    expect(workflowRepository.updateBookingStatus).not.toHaveBeenCalled();
  });

  test('gives the provider no grace period', async () => {
    workflowRepository.findBookingById.mockResolvedValue(confirmedBooking(minutesAgo(10)));

    await expect(workflowService.updateBooking(BOOKING_ID, 'provider-user', ['provider'], { status: 'cancelled' }))
      .rejects.toMatchObject({ code: 'CANCELLATION_WINDOW_PASSED' });
    expect(workflowRepository.updateBookingStatus).not.toHaveBeenCalled();
  });
});
