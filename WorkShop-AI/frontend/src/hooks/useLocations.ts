import { useEffect, useMemo, useState } from 'react';
import { locationsApi } from '../api/locations';
import type { Location } from '../types/api';

export type LocationsStatus = 'loading' | 'success' | 'error';

export function useLocations() {
  const [locations, setLocations] = useState<Location[]>([]);
  const [status, setStatus] = useState<LocationsStatus>('loading');

  useEffect(() => {
    let active = true;
    locationsApi.list()
      .then((response) => {
        if (!active) return;
        setLocations(response.locations);
        setStatus('success');
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error('Location request failed', error);
        setStatus('error');
      });
    return () => { active = false; };
  }, []);

  const selectableLocations = useMemo(
    () => locations.filter((location) => location.latitude !== null && location.longitude !== null),
    [locations],
  );

  return { locations, selectableLocations, status };
}
