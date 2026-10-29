import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useAssistantDraftContext } from './useAssistantDraftContext';

const location = { latitude: 40.99, longitude: 29.029, label: 'Kadıköy, Istanbul' };
afterEach(cleanup);

describe('Assistant per-message context', () => {
  it('does not consume selections before admission and excludes them after admission', () => {
    const { result } = renderHook(() => useAssistantDraftContext(location));
    const first = result.current.prepare(false);
    expect(first.context?.location).toMatchObject(location);
    expect(result.current.prepare(false).context).toEqual(first.context);
    act(() => first.admitted('turn-1'));
    expect(result.current.location).toEqual(location);
    expect(result.current.prepare(false).context).toBeNull();
    act(() => result.current.toggleLocation(true));
    expect(result.current.prepare(false).context).toEqual(first.context);
  });

  it('acknowledging an older selection cannot consume a newer edit or re-inclusion', () => {
    const { result } = renderHook(() => useAssistantDraftContext(location));
    const older = result.current.prepare(false);
    act(() => result.current.editLocation({ ...location, label: 'Istanbul' }));
    act(() => older.admitted('turn-1'));
    expect(result.current.prepare(false).context?.location?.label).toBe('Istanbul');
    const second = result.current.prepare(false);
    act(() => result.current.toggleLocation(false));
    act(() => result.current.toggleLocation(true));
    act(() => second.admitted('turn-2'));
    expect(result.current.includeLocation).toBe(true);
  });

  it('serializes the explicit zone and consumes schedule separately from location', () => {
    const { result } = renderHook(() => useAssistantDraftContext(location));
    act(() => result.current.editSchedule('date', '2026-10-10'));
    act(() => result.current.editSchedule('start', '10:00'));
    act(() => result.current.editSchedule('end', '12:00'));
    act(() => result.current.editSchedule('timezone', 'Europe/Istanbul'));
    expect(result.current.prepare(false).context).toMatchObject({
      starts_at: '2026-10-10T10:00:00+03:00', ends_at: '2026-10-10T12:00:00+03:00', timezone: 'Europe/Istanbul',
    });
    const submitted = result.current.prepare(false);
    act(() => submitted.admitted('turn-1'));
    act(() => result.current.editSchedule('end', '13:00'));
    expect(result.current.prepare(true).context).toMatchObject({ ends_at: '2026-10-10T13:00:00+03:00' });
    expect(result.current.prepare(true).context).not.toHaveProperty('location');
  });

  it('blocks incomplete changes to a saved interval but supports timezone-only initial input', () => {
    const { result } = renderHook(() => useAssistantDraftContext(null));
    act(() => result.current.editSchedule('timezone', 'Europe/Istanbul'));
    expect(result.current.prepare(false).context).toEqual({ timezone: 'Europe/Istanbul' });
    expect(() => result.current.prepare(true)).toThrow();
    act(() => result.current.toggleSchedule(false));
    expect(result.current.prepare(true).context).toBeNull();
  });

  it('empty or unchecked fields never request clearing saved server state', () => {
    const { result } = renderHook(() => useAssistantDraftContext(location));
    act(() => result.current.editLocation(null));
    act(() => result.current.editSchedule('date', ''));
    expect(result.current.prepare(true).context).toBeNull();
    expect(result.current.includeSchedule).toBe(false);
  });
});
