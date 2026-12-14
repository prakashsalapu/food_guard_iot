# UI-02A — Authentication presentation

This milestone redesigns public authentication while preserving the existing API, state store, session architecture, route guards and dashboard redirection. It stops before Google integration (UI-02B), browser geolocation (UI-02C) and Phase 8.

## Layout and assets

UI-02B connects the social controls on sign-in, role selection and registration. The unavailable state below describes UI-02A and is retained for installations without a Google client ID. See [Google authentication](GOOGLE_AUTH.md).

`frontend/src/auth/AuthLayout.tsx` provides the shared responsive split panel. Existing `AuthFrame` delegates to it, preserving the form API. The dark branding panel uses the existing HeartHandshake identity, Plus Jakarta Sans, lime accents and a three-slide capability carousel. The white panel holds the sign-in, role-selection, registration and generic registration-receipt states. Long content expands naturally; there is no fixed form height or clipped action area. Mobile uses a compact brand panel and prioritizes the form.

The carousel supports manual pagination, explicit pause/play, hover/focus pause, document-visibility pause and reduced motion. Motion handles entrance and crossfade/vertical transitions. Animations do not block form input. Auth-specific styles are scoped to `.auth-experience`; the homepage and authenticated application retain their existing presentation.

The optimized photograph is locally bundled. Its source, author and licence are documented in [the asset register](../frontend/src/auth/assets/README.md). No reference image accompanied the supplied text attachment, so the design follows the brief's written composition. A pixel comparison against the absent reference was not possible.

## Existing authentication behavior

- Sign-in still calls the existing `authApi.login` with the original Zod-validated email/password fields. `homePath` controls role-based dashboard or pending-account redirection.
- Access tokens remain in the existing in-memory store. Refresh-cookie rotation, Web Locks, CSRF, logout, authorization and API error contracts are unchanged. No new local/session storage is used.
- Google buttons are disabled with an explicit unavailable explanation. No fake OAuth request or new Google route is added. Recovery and remember-me controls are omitted because supported recovery routes and a configurable persistence preference are absent.
- Invalid credentials and suspended-account login retain the server's generic error policy. Registration retains its generic 202 message, including existing-email submissions. The UI does not infer that an account was created, verified or approved.
- Only donor, orphanage and volunteer can be selected. Native radios expose selected state and keyboard navigation. Continue navigates to the existing role route. The change-role link carries the role in a query parameter so returning to selection preserves it; no secrets are added to URLs.

## Registration and location

Registration has Account, Details, Location and Review steps. The original required email, password, role, displayName, adultContact and servicePoint fields are preserved. No unsupported capacity, availability, address, consent or organization-registration fields are introduced. Values remain in React Hook Form memory between steps. Passwords are cleared when the generic submission receipt is displayed.

`registration-schema.ts` adds browser-only password confirmation. The production registration contract is unchanged. Submission explicitly allowlists the original API fields, excluding confirmation and step state. Password guidance uses the real minimum 12-character and maximum 72-UTF-8-byte limits; no new complexity policy is imposed. Server field errors return the user to the relevant step without discarding inputs.

Public forms no longer expose coordinate inputs. `LocationSelector` has a reusable controlled `value/onChange/error` interface for later consented geolocation. The existing backend still requires a geographic point, so UI-02A includes explicit map-pin selection to keep registration functional while UI-02C is deferred. The map's initial world viewport is not a selected or submitted service point. A user must zoom to neighborhood level and explicitly select a point; keyboard panning/zoom and Enter or a center-selection button are supported. No browser geolocation call occurs.

The Leaflet module is loaded only when the user opens the map. OpenStreetMap attribution remains visible. Tile failure is explained, prevents new pin selection and never substitutes a default. Until UI-02C or another approved location provider is available, a new registration requires working map tiles. Authenticated profile coordinate editing remains unchanged because it is outside this public-authentication milestone.

## Verification

From `frontend`:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
node node_modules/@playwright/test/cli.js test --config tests/auth-ui/playwright.config.ts
node node_modules/@playwright/test/cli.js test --config tests/homepage/playwright.config.ts
```

The UI-02A suite starts a separate Vite server on port 5187 and uses installed Edge. It uses test-only HTTP responses and image tiles, exercising the real frontend services and components without live credentials, database writes or automated public tile-provider traffic. It checks four-role dashboard redirection, three-role registration, generic receipt, exact registration payload fields, confirmation, required location, input preservation, server-error step mapping, pending/disabled submits, unavailable Google/GPS, role persistence and keyboard selection, tile failure, carousel timing and pause, reduced motion, and reflow at 360, 390, 768, 1024 and 1440 px.

Screenshots under ignored `frontend/test-results/auth-ui/` include desktop/mobile login, desktop role selection/registration and mobile registration review. Desktop and mobile renders were inspected; the refinement pass corrected headline spacing and removed the noninteractive route-heading focus ring while retaining visible control focus.

The final accessibility refinement clips the inactive skip link so it stays hidden in scrolled full-page captures. Activating it by keyboard focuses the form's main landmark. The mobile volunteer registration check also verifies this behavior.

`tests/browser/auth.spec.ts` was adapted to the new steps and explicit pin selection for future isolated live-backend regression runs. Those database-backed tests were not run for UI-02A. The browser results here establish frontend behavior with controlled transport responses, not live authentication-provider, database or email delivery acceptance. Full screen-reader/WCAG, 200% zoom and cross-browser verification remain separate gates. Existing Zod annotation and large application bundle warnings remain.
