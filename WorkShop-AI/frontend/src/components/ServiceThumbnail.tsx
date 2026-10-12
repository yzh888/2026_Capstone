import { useState } from 'react';

export function ServiceThumbnail({ imageUrl, label }: { imageUrl?: string | null; label: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const canShowImage = Boolean(imageUrl && failedUrl !== imageUrl);

  return <figure className="service-thumbnail">
    {canShowImage
      ? <img src={imageUrl!} alt={`${label} service`} onError={() => setFailedUrl(imageUrl!)} />
      : <span role="img" aria-label={`${label} service image unavailable`} />}
  </figure>;
}
