import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export function ServiceThumbnail({ imageUrl, label }: { imageUrl?: string | null; label: string }) {
  const { t } = useTranslation();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const canShowImage = Boolean(imageUrl && failedUrl !== imageUrl);

  return <figure className="service-thumbnail">
    {canShowImage
      ? <img src={imageUrl!} alt={t('search.thumbnail.alt', { label })} onError={() => setFailedUrl(imageUrl!)} />
      : <span role="img" aria-label={t('search.thumbnail.unavailable', { label })} />}
  </figure>;
}
