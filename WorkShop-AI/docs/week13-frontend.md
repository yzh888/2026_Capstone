# Week 13 frontend handoff

## Scope

Work is local on the existing `frontend` branch. No backend endpoints, database migrations, auth rules, booking/payment state transitions or API contracts were changed.

- Web: public `/help` and `/faq` routes, category deep links (`?category=providers`), question search, clearable empty results, native accessible disclosure controls, customer/provider guides and support navigation.
- Mobile: `/help`, linked from customer and provider Account; matching guides, searchable category FAQ and expandable answers. Help is outside role guards; existing auth/customer/provider groups keep their original priority.
- Contact Support uses a real configured HTTPS URL or email. Missing/invalid configuration displays an availability message. No ticket form or fake submission endpoint exists.
- Existing Landing structure and registration destinations are preserved. Mobile navigation stays available, keyboard focus and skip links are clearer, decorative art is hidden from assistive technology, CTA and secondary text contrast is improved, and reduced-motion preferences are respected.
- Web loading state announces busy status and uses assistant-specific wording where applicable. Mobile primary buttons expose disabled/busy state; provider profile has a spinner and read-only retry; both Account screens handle sign-out errors.

## Public configuration

All variables below are public build-time configuration, never secrets. Restart development servers/rebuild after changing them. Set real values locally or in deployment settings, not in committed populated `.env` files.

| Variable | Purpose |
| --- | --- |
| `VITE_SITE_URL` | Confirmed absolute HTTPS deployment URL; adds `og:url` and the WebSite schema URL |
| `VITE_OG_IMAGE_URL` | Optional real absolute HTTPS sharing image; no image is invented when missing |
| `VITE_SUPPORT_URL` | Real HTTPS support page; takes priority over email |
| `VITE_SUPPORT_EMAIL` | Real support inbox; produces a mailto link |
| `VITE_ANALYTICS_ENABLED` | Defaults to false; enables local marketing events only |
| `EXPO_PUBLIC_SUPPORT_URL` | Mobile equivalent of the real support URL |
| `EXPO_PUBLIC_SUPPORT_EMAIL` | Mobile equivalent of the real support inbox |

No analytics vendor has been selected. No Tracking ID, external script or collection endpoint has been invented. Setting the analytics flag **does not send data to a statistics platform**. Once a platform is confirmed, connect its adapter and document the actual provider-specific variables/ID before claiming analytics collection is live.

The `workshop:marketing` window event carries only `{ event, source }`:

- `landing_cta`: `header`, `hero`, `services`, `provider`, `final`, `footer` distinguish signup links.
- `help_category`: `help` records category interaction without the search text.
- `support_contact`: `help` records configured contact-link clicks.

Example integration point for a future chosen platform (not a working collection implementation): subscribe with `window.addEventListener('workshop:marketing', handler)` and forward only the documented event fields through that platform's approved adapter. Do not forward URLs, request text, credentials, chat messages or addresses. Respect the deployment's consent requirements before loading that adapter.

## SEO behavior and limits

The initial built HTML contains the landing title, description, Open Graph type/site/title/description, Twitter summary card and WebSite JSON-LD. Vite injects optional real URL/image values at build time. No SearchAction, rating, address or unimplemented search URL is asserted. Schema serialization escapes `<` to keep script contents safe.

Help/FAQ update title, description and relevant Open Graph fields on navigation and restore them on unmount. FAQPage JSON-LD matches the currently rendered questions. There is deliberately no global homepage canonical on every SPA route.

This remains the existing client-rendered SPA. Crawlers that do not execute JavaScript see landing metadata on help deep links; unique static help previews require a separately agreed prerendering/hosting change. Configure the host to serve the SPA entry on `/help` and `/faq` refreshes. Validate real social previews and optional share images after the domain is confirmed. FAQ markup does not guarantee search-result enhancements.

## Validation

- Web production build and TypeScript: passed. Existing bundle-size advisory remains; no broad bundle refactor was introduced.
- Eight new Vitest cases: passed, covering filtering/deep links, empty recovery, support configuration safety, matching FAQ schema, Web/Mobile content parity, safe JSON serialization and disabled/enabled CTA events.
- Full suite, using the same installed dependencies for a temporary archive of HEAD and the working tree: baseline **194 passed / 38 failed**, working tree **202 passed / 38 failed**. The failed test identities are unchanged.
- Existing failures: `CustomerActivityHeader.test.tsx` (2, missing AuthProvider); `Layout.test.tsx` (11), `Bookings.test.tsx` (6), `MessagesPage.test.tsx` (18), primarily outdated support API mocks; `CustomerRequestsPage.test.tsx` (1, list-call expectation). These unrelated tests were not rewritten to conceal failures.
- Mobile ESLint: passed. TypeScript reports the same two errors on HEAD and the working tree: missing direct `expo-modules-core` resolution in `src/hooks/useAiConversation.ts`, and unsupported `animationName` typing in `src/styles/index.ts`. No new errors in changed screens.
- Browser checks: landing, Help Center and FAQ at 320/375/768/1024/1440 px; search empty recovery and contact deep-link focus. No page errors or horizontal overflow in those checks.
- Production preview: 15 layout checks passed; six axe scans (375px and 1440px on each public page) reported no WCAG 2 A/AA or WCAG 2.1 AA violations. Keyboard disclosure, contact focus, metadata restoration and search recovery passed. This automated scan does not replace screen-reader/device testing.

The existing `frontend/pnpm-lock.yaml` does not match package.json (Stripe/Socket.IO additions). Dependencies were installed using `pnpm install --lockfile=false --ignore-scripts` without changing package manifests or the existing lockfile. Verification therefore uses versions satisfying the current manifest, rather than a reproducible frozen installation. Align the lockfile as a separate team dependency task.

## Remaining environment acceptance

1. Supply the real domain, optional share image and support channel. Check email/browser handoff on a device.
2. Choose an analytics platform and connect its real adapter/ID; verify event reception and consent behavior.
3. Run Android/iOS device checks for Help, large text, screen readers, landscape and navigation back to Account. Native runtime and device tests have not been performed here.
4. With working backend/test accounts, smoke-test customer request → quote → booking → payment/review, provider requests/bookings, messaging, session expiry and network recovery. No backend or credentials were used for these flows in this change.
5. Coordinate the existing Web test-mock failures, Mobile type errors and lockfile drift with their owners. Do not treat them as passing checks.

The UI/UX audit covered routes, shared components/styles and existing state implementations in search, requests, bookings and accounts. It does not claim exhaustive authenticated-page, assistive-technology or native-device acceptance. Admin management, onboarding, AI behavior and business workflows remain with their existing owners.

Static help content is mirrored in `frontend/src/content/help.ts` and `mobile/src/content/help.ts` to avoid changing either app's build boundaries. The parity test detects drift. Update both when workflows change. Expo SDK 54 router guidance was checked against the official SDK 54 source because the versioned website redirected to latest: https://github.com/expo/expo/blob/sdk-54/docs/pages/versions/v54.0.0/sdk/router.mdx.
