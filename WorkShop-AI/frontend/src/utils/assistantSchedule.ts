import type { AiContext } from '../types/aiV3';
import { zonedDateTime } from './timezone';

export function assistantSchedule(date: string, start: string, end: string, timezone: string, hasSavedInterval = false): Pick<AiContext, 'starts_at' | 'ends_at' | 'timezone'> | null {
  if (!date && !start && !end && !timezone) return null;
  if (!timezone || (timezone !== 'UTC' && !timezone.includes('/'))) throw new Error('Choose a service timezone.');
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }).format(); }
  catch { throw new Error('Choose a valid service timezone.'); }
  if (!date && !start && !end) {
    if (hasSavedInterval) throw new Error('A saved schedule exists. Supply the complete date, start time, end time and timezone to change it.');
    return { timezone };
  }
  if (!date || !start || !end) throw new Error('Complete the requested date, start time and end time.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) throw new Error('Use a valid date and time.');
  const timestamp = (time: string) => {
    const wall = `${date}T${time}:00`;
    const instant = zonedDateTime(date, time, timezone);
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    const local = (value: Date) => {
      const parts = formatter.formatToParts(value);
      const part = (key: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === key)!.value;
      return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:${part('second')}`;
    };
    if (!Number.isFinite(instant.getTime()) || local(instant) !== wall) throw new Error('This local date or time does not exist. Choose another time.');
    // Sample offsets around the date and reject repeated wall times at zone transitions.
    const candidates = new Set<number>();
    const intended = Date.parse(wall + 'Z');
    for (let hours = -36; hours <= 36; hours += 6) {
      const sample = new Date(instant.getTime() + hours * 3600000);
      const offset = Date.parse(local(sample) + 'Z') - sample.getTime();
      const candidate = intended - offset;
      if (local(new Date(candidate)) === wall) candidates.add(candidate);
    }
    if (candidates.size !== 1) throw new Error('This time occurs twice in the selected timezone. Choose an unambiguous time.');
    const offsetMinutes = (intended - instant.getTime()) / 60000;
    if (!Number.isInteger(offsetMinutes)) throw new Error('Choose another date for this timezone.');
    const offset = `${offsetMinutes < 0 ? '-' : '+'}${String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(2, '0')}:${String(Math.abs(offsetMinutes) % 60).padStart(2, '0')}`;
    return wall + offset;
  };
  const starts_at = timestamp(start), ends_at = timestamp(end);
  if (Date.parse(ends_at) <= Date.parse(starts_at)) throw new Error('End time must be after start time on the requested date.');
  return { starts_at, ends_at, timezone };
}
