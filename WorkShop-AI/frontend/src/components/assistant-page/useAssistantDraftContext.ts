import { useRef, useState } from 'react';
import type { AiContext } from '../../types/aiV3';
import type { SearchLocation } from '../../types/api';
import { aiSearchContext } from '../../utils/aiSearchContext';
import { assistantSchedule } from '../../utils/assistantSchedule';
import { emptySearchSchedule, type SearchSchedule } from '../../utils/aiSearchContext';

type Receipt = { version: number; turnId: string };

/** Drafts are consumed by admission, never by clicking Send or by assuming success. */
export function useAssistantDraftContext(initialLocation: SearchLocation | null) {
  const [location, setLocation] = useState(initialLocation);
  const [schedule, setSchedule] = useState(emptySearchSchedule);
  const [versions, setVersions] = useState({ location: initialLocation ? 1 : 0, schedule: 0, admittedLocation: 0, admittedSchedule: 0 });
  const [receipts, setReceipts] = useState<{ location?: Receipt; schedule?: Receipt }>({});
  const locationVersion = useRef(versions.location), scheduleVersion = useRef(0);
  const [includeLocation, setIncludeLocation] = useState(Boolean(initialLocation));
  const [includeSchedule, setIncludeSchedule] = useState(false);
  const editLocation = (value: SearchLocation | null) => {
    setLocation(value); const version = ++locationVersion.current;
    setVersions(v => ({ ...v, location: version })); setIncludeLocation(Boolean(value));
  };
  const editSchedule = (field: keyof SearchSchedule, value: string) => {
    const next = { ...schedule, [field]: value };
    setSchedule(next); const version = ++scheduleVersion.current;
    setVersions(v => ({ ...v, schedule: version })); setIncludeSchedule(Object.values(next).some(Boolean));
  };
  const toggleLocation = (include: boolean) => {
    if (include) { const version = ++locationVersion.current; setVersions(v => ({ ...v, location: version })); }
    setIncludeLocation(include);
  };
  const toggleSchedule = (include: boolean) => {
    if (include) { const version = ++scheduleVersion.current; setVersions(v => ({ ...v, schedule: version })); }
    setIncludeSchedule(include);
  };
  /**
   * `forceLocation` includes the current selection in this one request even if it is not
   * marked for the next message (an explicit "Use this location" action). It is versioned
   * exactly like re-including the selection, so admission clears it the same way.
   */
  const prepare = (hasSavedInterval: boolean, options: { forceLocation?: boolean } = {}) => {
    const forced = Boolean(options.forceLocation && location);
    let locationDraftVersion = versions.location;
    if (forced) {
      const version = ++locationVersion.current;
      locationDraftVersion = version;
      setVersions(v => ({ ...v, location: version }));
    }
    const context: AiContext = {
      ...aiSearchContext(includeLocation || forced ? location : null, null),
      ...(includeSchedule ? assistantSchedule(schedule.date, schedule.start, schedule.end, schedule.timezone, hasSavedInterval) : null),
    };
    const sentLocation = context.location ? locationDraftVersion : null;
    const sentSchedule = context.timezone ? versions.schedule : null;
    return {
      context: Object.keys(context).length ? context : null,
      admitted(turnId: string) {
        setVersions(v => ({ ...v,
          admittedLocation: Math.max(v.admittedLocation, sentLocation ?? 0),
          admittedSchedule: Math.max(v.admittedSchedule, sentSchedule ?? 0),
        }));
        setReceipts(r => ({ ...r,
          ...(sentLocation !== null ? { location: { version: sentLocation, turnId } } : {}),
          ...(sentSchedule !== null ? { schedule: { version: sentSchedule, turnId } } : {}),
        }));
        if (sentLocation !== null && locationVersion.current === sentLocation) setIncludeLocation(false);
        if (sentSchedule !== null && scheduleVersion.current === sentSchedule) setIncludeSchedule(false);
      },
    };
  };
  return { location, schedule, versions, receipts, includeLocation, includeSchedule,
    editLocation, editSchedule, toggleLocation, toggleSchedule, prepare };
}
