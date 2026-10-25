// No vendor is selected implicitly. A configured integration can subscribe to this
// event and forward the allowlisted payload to the team's chosen platform.
export type MarketingEvent =
  'landing_cta' | 'help_category' | 'support_contact';
export type MarketingSource =
  'header' | 'hero' | 'services' | 'provider' | 'footer' | 'final' | 'help';
export function trackMarketing(event: MarketingEvent, source: MarketingSource) {
  if (import.meta.env.VITE_ANALYTICS_ENABLED !== 'true') return;
  try {
    window.dispatchEvent(
      new CustomEvent('workshop:marketing', { detail: { event, source } }),
    );
  } catch {
    /* Analytics must not interrupt navigation or a business action. */
  }
}
