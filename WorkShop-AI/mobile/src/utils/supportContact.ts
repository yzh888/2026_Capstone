export function supportContact(email?: string, url?: string) {
  if (url?.trim()) {
    try {
      const parsed = new URL(url.trim());
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password)
        return parsed.href;
    } catch {
      /* Invalid configuration must never become an unsafe link. */
    }
  }
  const address = email?.trim();
  return address &&
    /^[^\s@?&#%:/\\]+@[^\s@?&#%:/\\]+\.[^\s@?&#%:/\\]+$/.test(address)
    ? `mailto:${address}`
    : null;
}
