import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { httpsUrl } from '../lib/seo';

export const siteDescription =
  'Find local service providers, compare quotes and manage bookings with WorkShop AI.';
export function PageMetadata({
  title,
  description = siteDescription,
}: {
  title: string;
  description?: string;
}) {
  const { pathname } = useLocation();
  useEffect(() => {
    const previousTitle = document.title;
    document.title = title;
    const descriptionNode = document.querySelector<HTMLMetaElement>(
      'meta[name="description"]',
    );
    const previousDescription = descriptionNode?.content;
    if (descriptionNode) descriptionNode.content = description;
    const restore: (() => void)[] = [];
    for (const [property, content] of [
      ['og:title', title],
      ['og:description', description],
      [
        'og:url',
        httpsUrl(import.meta.env.VITE_SITE_URL)
          ? new URL(pathname, import.meta.env.VITE_SITE_URL).href
          : undefined,
      ],
    ]) {
      if (!content) continue;
      const existing = document.querySelector<HTMLMetaElement>(
        `meta[property="${property}"]`,
      );
      const node = existing || document.createElement('meta');
      const previous = node.content;
      node.setAttribute('property', property!);
      node.content = content;
      if (!existing) document.head.appendChild(node);
      restore.push(() => {
        if (existing) node.content = previous;
        else node.remove();
      });
    }
    return () => {
      restore.forEach((fn) => fn());
      document.title = previousTitle;
      if (descriptionNode && previousDescription !== undefined)
        descriptionNode.content = previousDescription;
    };
  }, [title, description, pathname]);
  return null;
}
