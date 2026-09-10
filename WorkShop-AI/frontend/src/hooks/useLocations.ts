import { useEffect, useMemo, useState } from 'react';
import { locationsApi } from '../api/locations';
import type { Location } from '../types/api';

export type LocationsStatus = 'loading' | 'success' | 'error';

export function useLocations() {
  const [locations, setLocations] = useState<Location[]>([]);
  const [status, setStatus] = useState<LocationsStatus>('loading');

  useEffect(() => {
    const controller = new AbortController();
    locationsApi.list(controller.signal)
      .then((response) => {
        setLocations(response.locations);
        setStatus('success');
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error('Location request failed', error);
        setStatus('error');
      });
    return () => controller.abort();
  }, []);

  const selectableLocations = useMemo(
    () => locations.filter((location) => location.latitude !== null && location.longitude !== null),
    [locations],
  );

  return { locations, selectableLocations, status };
}
