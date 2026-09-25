import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiRequest, cachedApiRead, clearApiCache, configureTokenStore } from './client';
import { bookingsApi } from './bookings';
const fetchMock = vi.fn<typeof fetch>();
let access = 'customer';
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
beforeEach(() => {
  clearApiCache(); access = 'customer'; fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock);
  configureTokenStore({ getAccessToken: () => access, getRefreshToken: () => null, clear: () => clearApiCache(), setSession: () => {} });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
it('coalesces concurrent Dashboard and list reads and reuses the result across navigation', async () => {
  fetchMock.mockResolvedValue(json({ bookings: [], pagination: { totalPages: 1 } }));
  await Promise.all([bookingsApi.all(new AbortController().signal), bookingsApi.all(new AbortController().signal)]);
  await bookingsApi.all(new AbortController().signal);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it('reuses all pages, not just the first page', async () => {
  fetchMock.mockResolvedValueOnce(json({ bookings: [{ id: 'one' }], pagination: { totalPages: 2 } })).mockResolvedValueOnce(json({ bookings: [{ id: 'two' }], pagination: { totalPages: 2 } }));
  expect(await bookingsApi.all()).toHaveLength(2); expect(await bookingsApi.all()).toHaveLength(2);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it('manual or pre-submit checks bypass cached data', async () => {
  fetchMock.mockImplementation(async () => json({ bookings: [], pagination: { totalPages: 1 } }));
  await bookingsApi.all(); await bookingsApi.all(undefined, true);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it('cancelling one consumer does not cancel a shared read for another', async () => {
  let done!: (response: Response) => void;
  fetchMock.mockReturnValue(new Promise(r => { done = r; }));
  const controller = new AbortController();
  const first = cachedApiRead('/bookings', controller.signal);
  const second = cachedApiRead('/bookings', new AbortController().signal);
  const assertion = expect(first).rejects.toMatchObject({ name: 'AbortError' });
  controller.abort(); done(json({ bookings: [] }));
  await assertion; await expect(second).resolves.toEqual({ bookings: [] }); expect(fetchMock).toHaveBeenCalledTimes(1);
});
it('clears private results on account change and rejects old responses', async () => {
  let done!: (response: Response) => void;
  fetchMock.mockReturnValueOnce(new Promise(r => { done = r; }));
  const old = cachedApiRead('/bookings'); const assertion = expect(old).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
  clearApiCache(); access = 'other'; done(json({ private: 'old' })); await assertion;
  fetchMock.mockResolvedValueOnce(json({ private: 'new' }));
  await expect(cachedApiRead('/bookings')).resolves.toEqual({ private: 'new' });
});
it('invalidates booking reads after mutation but retains unchanged location data', async () => {
  fetchMock.mockImplementation(async () => json({}));
  await cachedApiRead('/bookings'); await bookingsApi.provider('p');
  await apiRequest('/bookings/b', { method: 'PATCH', body: JSON.stringify({ status: 'cancelled' }) });
  await bookingsApi.provider('p'); await cachedApiRead('/bookings');
  expect(fetchMock).toHaveBeenCalledTimes(4);
});
it('does not let a pre-mutation request repopulate the cache after mutation', async () => {
  let done!: (response: Response) => void;
  fetchMock.mockReturnValueOnce(new Promise(r => { done = r; }));
  const old = cachedApiRead('/bookings');
  fetchMock.mockResolvedValueOnce(json({})); await apiRequest('/bookings/b', { method: 'PATCH', body: '{}' });
  done(json({ stale: true })); await old;
  fetchMock.mockResolvedValueOnce(json({ stale: false }));
  await expect(cachedApiRead('/bookings')).resolves.toEqual({ stale: false }); expect(fetchMock).toHaveBeenCalledTimes(3);
});
it('honours Retry-After without repeatedly hitting the server', async () => {
  vi.useFakeTimers();
  fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'Retry-After': '120' } }));
  await expect(cachedApiRead('/bookings')).rejects.toMatchObject({ status: 429 });
  await expect(cachedApiRead('/bookings', undefined, true)).rejects.toMatchObject({ status: 429 });
  await expect(cachedApiRead('/quotes/q')).rejects.toMatchObject({ status: 429 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(120001); fetchMock.mockResolvedValueOnce(json({}));
  await cachedApiRead('/bookings'); expect(fetchMock).toHaveBeenCalledTimes(2);
});
it('expires short-lived booking data instead of serving it indefinitely', async () => {
  vi.useFakeTimers(); fetchMock.mockImplementation(async () => json({}));
  await cachedApiRead('/bookings'); vi.advanceTimersByTime(29_999); await cachedApiRead('/bookings');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(2); await cachedApiRead('/bookings'); expect(fetchMock).toHaveBeenCalledTimes(2);
});
it('invalidates pre-submit reads even if the mutation response is lost', async () => {
  fetchMock.mockResolvedValueOnce(json({ old: true })); await cachedApiRead('/bookings');
  fetchMock.mockRejectedValueOnce(new TypeError('offline'));
  await expect(apiRequest('/bookings', { method: 'POST', body: '{}' })).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  fetchMock.mockResolvedValueOnce(json({ old: false }));
  await expect(cachedApiRead('/bookings')).resolves.toEqual({ old: false }); expect(fetchMock).toHaveBeenCalledTimes(3);
});
