const bookingAvailabilityRepository = require('../repositories/booking-availability.repository');
const { AppError } = require('../utils/app-error');

// Throws when a provider cannot take the window [startsAt, endsAt].
//
//   409 PROVIDER_UNAVAILABLE   the window is outside the provider's published
//                              availability (weekly template + validity dates)
//   409 BOOKING_CONFLICT       an active booking already overlaps the window
//
// Pass `client` when calling inside a transaction: the provider row is then
// locked so two concurrent bookings cannot both pass the conflict check.
// `excludeBookingId` lets a booking be re-validated against everything but
// itself (used when a provider confirms a pending booking).
//
// Provider with no availability rows at all: the schedule has simply not
// been published yet, so only the conflict check applies. Change
// `allowUnpublishedSchedule` to false to require a published schedule.
async function assertProviderSlot(
  providerId,
  startsAt,
  endsAt,
  { client, excludeBookingId = null, allowUnpublishedSchedule = true, allowPartialAvailability = false } = {},
) {
  if (client) await bookingAvailabilityRepository.lockProvider(providerId, client);

  const availability = await getProviderWindowAvailability(providerId, startsAt, endsAt, client);
  if (availability.status === 'unpublished' && !allowUnpublishedSchedule) {
    throw new AppError(409, 'PROVIDER_UNAVAILABLE', 'The provider has not published availability.', availability);
  }
  if (availability.status === 'none' || availability.status === 'partial' && !allowPartialAvailability) {
    throw new AppError(
      409,
      'PROVIDER_UNAVAILABLE',
      'The requested time is outside the provider\'s availability.',
      availability,
    );
  }

  const conflictId = await bookingAvailabilityRepository.findConflictingBooking(
    providerId,
    startsAt,
    endsAt,
    excludeBookingId,
    client,
  );
  if (conflictId) {
    throw new AppError(409, 'BOOKING_CONFLICT', 'The provider already has a booking in this time window.', {
      conflictingBookingId: conflictId,
    });
  }
  return availability;
}

async function getProviderWindowAvailability(providerId, startsAt, endsAt, client) {
  return bookingAvailabilityRepository.getProviderWindowAvailability(providerId, startsAt, endsAt, client);
}

module.exports = { assertProviderSlot, getProviderWindowAvailability };
