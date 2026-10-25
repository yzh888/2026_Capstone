import { afterEach, expect, it, vi } from 'vitest';
import { supportContact } from './supportContact';
import { serializeSchema, websiteSchema } from './seo';
import { trackMarketing } from './analytics';
import { supportContact as mobileSupportContact } from '../../../mobile/src/utils/supportContact';

afterEach(() => vi.unstubAllEnvs());
it('rejects unsafe support configuration and falls back to a valid email', () => {
  expect(supportContact(undefined, 'javascript:alert(1)')).toBeNull();
  expect(supportContact('help@example.test', 'http://example.test')).toBe(
    'mailto:help@example.test',
  );
  expect(supportContact('help@example.test?bcc=other@example.test')).toBeNull();
  expect(supportContact('', 'https://support.example.test/help')).toBe(
    'https://support.example.test/help',
  );
});
it('omits an unconfirmed site URL and safely serializes script content', () => {
  expect(websiteSchema()).not.toHaveProperty('url');
  expect(websiteSchema('https://example.test')).toHaveProperty(
    'url',
    'https://example.test/',
  );
  const payload = { text: '</script><script>alert(1)</script>' };
  expect(serializeSchema(payload)).not.toContain('</script>');
  expect(JSON.parse(serializeSchema(payload))).toEqual(payload);
});
it('rejects encoded mail headers and keeps valid plus-addressed inboxes on both clients', () => {
  for (const contact of [supportContact, mobileSupportContact]) {
    expect(contact('help%0d%0aBcc:other@example.test')).toBeNull();
    expect(contact('help@example.test%3fsubject=unexpected')).toBeNull();
    expect(contact('help+team@example.test')).toBe(
      'mailto:help+team@example.test',
    );
  }
});
it('dispatches only explicit marketing metadata when enabled and is quiet by default', () => {
  const listener = vi.fn();
  window.addEventListener('workshop:marketing', listener);
  vi.stubEnv('VITE_ANALYTICS_ENABLED', 'false');
  trackMarketing('landing_cta', 'hero');
  expect(listener).not.toHaveBeenCalled();
  vi.stubEnv('VITE_ANALYTICS_ENABLED', 'true');
  trackMarketing('landing_cta', 'provider');
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener.mock.calls[0][0].detail).toEqual({
    event: 'landing_cta',
    source: 'provider',
  });
  window.removeEventListener('workshop:marketing', listener);
});
