import { useMemo } from 'react';
import { useLocations } from '../../hooks/useLocations';
import type { SearchLocation } from '../../types/api';

interface LocationSelectProps {
  id: string;
  value: SearchLocation | null;
  onChange(location: SearchLocation | null): void;
}

export function LocationSelect({ id, value, onChange }: LocationSelectProps) {
  const { selectableLocations, status } = useLocations();
  const options = useMemo(() => {
    const seen = new Set<string>();
    return selectableLocations.filter((location) => {
      const label = `${location.district || location.city}, ${location.city}`;
      if (seen.has(label)) return false;
      seen.add(label);
      return true;
    });
  }, [selectableLocations]);
  const selected = options.find((location) =>
    (location.latitude === value?.latitude &&
      location.longitude === value?.longitude) ||
    `${location.district || location.city}, ${location.city}` === value?.label);

  return <select
    id={id}
    value={selected?.id ?? (value ? 'current-location' : '')}
    onChange={(event) => {
      if (event.target.value === 'current-location') return;
      const location = options.find((item) => item.id === event.target.value);
      onChange(location ? {
        label: `${location.district || location.city}, ${location.city}`,
        latitude: location.latitude!,
        longitude: location.longitude!,
      } : null);
    }}
    disabled={status === 'loading'}
  >
    <option value="">{status === 'loading' ? 'Loading locations…' : status === 'error' ? 'Locations unavailable' : 'Any location (optional)'}</option>
    {value && !selected ? <option value="current-location">{value.label}</option> : null}
    {options.map((location) => <option value={location.id} key={location.id}>
      {location.district || location.city}, {location.city}
    </option>)}
  </select>;
}
