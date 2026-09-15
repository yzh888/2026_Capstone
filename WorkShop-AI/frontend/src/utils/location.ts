import type { Location } from '../types/api';

export function formatLocationLabel(location: Location) {
  if (location.district) return `${location.district}, ${location.city}`;
  if (location.city) return location.city;
  if (location.address) return location.address;
  return 'Service area';
}
