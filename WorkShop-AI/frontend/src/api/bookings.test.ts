import { beforeEach, expect, it, vi } from 'vitest';
import { cachedApiRead } from './client';
import { bookingsApi } from './bookings';
vi.mock('./client', () => ({ cachedApiRead: vi.fn() }));
beforeEach(() => vi.resetAllMocks());
it('loads every page and deduplicates bookings without treating page one as complete', async () => {
  vi.mocked(cachedApiRead).mockResolvedValueOnce({ bookings: [{ id: 'first' }], pagination: { totalPages: 2 } }).mockResolvedValueOnce({ bookings: [{ id: 'first' }, { id: 'last' }], pagination: { totalPages: 2 } });
  expect((await bookingsApi.all()).map(b => b.id)).toEqual(['first', 'last']);
  expect(cachedApiRead).toHaveBeenNthCalledWith(2, '/bookings?page=2&limit=100', undefined, false);
});
it('does not return partial data when a later page fails', async () => {
  vi.mocked(cachedApiRead).mockResolvedValueOnce({ bookings: [{ id: 'first' }], pagination: { totalPages: 2 } }).mockRejectedValueOnce(new Error('offline'));
  await expect(bookingsApi.all()).rejects.toThrow('offline');
});
it('does not fetch after cancellation', async () => {
  const controller = new AbortController(); controller.abort();
  await expect(bookingsApi.all(controller.signal)).rejects.toThrow();
  expect(cachedApiRead).not.toHaveBeenCalled();
});
