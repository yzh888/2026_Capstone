import type { AiContext } from '../types/aiV3';
import type { SearchLocation } from '../types/api';
import { assistantSchedule } from './assistantSchedule';

export interface SearchSchedule { date: string; start: string; end: string; timezone: string }
export const emptySearchSchedule = (): SearchSchedule => ({ date: '', start: '', end: '', timezone: '' });

/** Form input only. The server determines location/task authority and decisions. */
export function aiSearchContext(location: SearchLocation | null, schedule: SearchSchedule | null): AiContext | null {
  const context: AiContext = {};
  if (location) {
    if (!Number.isFinite(location.latitude) || Math.abs(location.latitude) > 90
      || !Number.isFinite(location.longitude) || Math.abs(location.longitude) > 180 || !location.label.trim()) {
      throw new Error('Choose a valid service location from the suggestions.');
    }
    context.location = { latitude: location.latitude, longitude: location.longitude, label: location.label.trim().slice(0, 160), precision: 'area_centre' };
  }
  if (schedule && Object.values(schedule).some(Boolean)) {
    if (!schedule.date || !schedule.start || !schedule.end || !schedule.timezone) {
      throw new Error('Complete the requested date, start time, end time and service timezone.');
    }
    Object.assign(context, assistantSchedule(schedule.date, schedule.start, schedule.end, schedule.timezone));
  }
  return Object.keys(context).length ? context : null;
}
