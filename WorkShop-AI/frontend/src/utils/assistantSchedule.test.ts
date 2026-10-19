import { expect, it } from 'vitest';
import { assistantSchedule } from './assistantSchedule';

it('serializes confirmed Istanbul wall time with the exact offset', () => {
  expect(assistantSchedule('2026-10-10', '10:00', '12:00', 'Europe/Istanbul')).toEqual({ starts_at: '2026-10-10T10:00:00+03:00', ends_at: '2026-10-10T12:00:00+03:00', timezone: 'Europe/Istanbul' });
});
it('omits an untouched optional schedule and permits explicit timezone confirmation alone', () => {
  expect(assistantSchedule('', '', '', '')).toBeNull();
  expect(assistantSchedule('', '', '', 'Europe/Istanbul')).toEqual({ timezone: 'Europe/Istanbul' });
});
it.each([
  ['2026-10-10', '10:00', '12:00', ''], ['2026-10-10', '', '12:00', 'UTC'],
  ['2026-10-10', '12:00', '10:00', 'UTC'], ['2026-10-10', '10:00', '10:00', 'UTC'],
  ['2026-02-30', '10:00', '12:00', 'UTC'], ['2026-10-10', '25:00', '26:00', 'UTC'],
  ['2026-10-10', '10:00', '12:00', '+03:00'], ['2026-10-10', '10:00', '12:00', 'Invalid/Zone'],
  ['2026-10-04', '02:30', '04:00', 'Australia/Sydney'], ['2026-04-05', '02:30', '04:00', 'Australia/Sydney'],
])('blocks incomplete/invalid/nonexistent/ambiguous interval %j', (date, start, end, zone) => {
  expect(() => assistantSchedule(date, start, end, zone)).toThrow();
});
