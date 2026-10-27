// Supplied only in HTML served by the dedicated synthetic acceptance launcher.
// This controls readiness UI; the server independently guards every message.
export function isPricingAcceptanceEnvironment() {
  return document.querySelector('meta[name="workshop-ai-pricing-acceptance"]') !== null;
}
