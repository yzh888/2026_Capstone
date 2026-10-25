import { expect, it } from 'vitest';
import { aiSearchContext } from './aiSearchContext';

it('omits untouched context and allowlists approximate explicit selections', () => {
  expect(aiSearchContext(null, null)).toBeNull();
  expect(aiSearchContext({ placeId: 'external-not-a-uuid', label: ' Area ', latitude: 41, longitude: 29 }, null))
    .toEqual({ location: { label: 'Area', latitude: 41, longitude: 29, precision: 'area_centre' } });
});
it.each([NaN, Infinity, 91])('rejects invalid latitude %s', latitude => {
  expect(() => aiSearchContext({ label: 'Area', latitude, longitude: 29 }, null)).toThrow('Choose a valid');
});
it('never invents an end time or service timezone', () => {
  expect(() => aiSearchContext(null, { date: '2035-01-10', start: '10:00', end: '', timezone: '' })).toThrow('Complete');
  expect(aiSearchContext(null, { date: '', start: '', end: '', timezone: '' })).toBeNull();
});
