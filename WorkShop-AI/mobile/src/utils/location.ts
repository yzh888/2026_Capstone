import i18n from '@/src/i18n';
import type { Location } from '@/src/types/serviceRequests';

export function formatLocationLabel(location: Pick<Location, 'city' | 'district'> | null | undefined) {
  const city = location?.city?.trim();
  const district = location?.district?.trim();
  if (district && city) return `${district}, ${city}`;
  return city || i18n.t('search.location.serviceArea');
}
