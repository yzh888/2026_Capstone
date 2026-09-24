import { useEffect, useState } from 'react';
import { providerApi } from '../api/provider';

interface ServiceImageReference {
  providerId?: string | null;
  serviceId?: string | null;
}

export function useServiceImages(references: ServiceImageReference[]) {
  const referenceKey = [...new Set(references.flatMap(({ providerId, serviceId }) =>
    providerId && serviceId ? [`${providerId}:${serviceId}`] : [],
  ))].sort().join('|');
  const [images, setImages] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    let active = true;
    const pairs = referenceKey ? referenceKey.split('|').map((pair) => {
      const separator = pair.indexOf(':');
      return { providerId: pair.slice(0, separator), serviceId: pair.slice(separator + 1) };
    }) : [];
    setImages(new Map());
    if (!pairs.length) return () => { active = false; };

    const providerIds = [...new Set(pairs.map(({ providerId }) => providerId))];
    const requestedServices = new Set(pairs.map(({ serviceId }) => serviceId));
    void Promise.allSettled(providerIds.map((providerId) => providerApi.listPortfolio(providerId))).then((results) => {
      if (!active) return;
      const next = new Map<string, string>();
      results.forEach((result) => {
        if (result.status !== 'fulfilled') return;
        result.value.items.forEach((item) => {
          const url = item.thumbnailUrl || item.mediaUrl;
          if (item.mediaType === 'image' && item.serviceId && requestedServices.has(item.serviceId) && url && !next.has(item.serviceId)) {
            next.set(item.serviceId, url);
          }
        });
      });
      setImages(next);
    });
    return () => { active = false; };
  }, [referenceKey]);

  return images;
}
