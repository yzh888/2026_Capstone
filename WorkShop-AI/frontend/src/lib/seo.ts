export function httpsUrl(value?: string) {
  try {
    const url = new URL(value?.trim() || '');
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

export function websiteSchema(siteUrl?: string) {
  const url = httpsUrl(siteUrl);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'WorkShop AI',
    description:
      'Find local service providers, compare quotes and manage bookings with WorkShop AI.',
    ...(url ? { url } : {}),
  };
}

// Safe both inside HTML script text and React script elements.
export function serializeSchema(value: unknown) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
