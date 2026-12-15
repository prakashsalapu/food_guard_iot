# User interface and interaction

Use React/Vite/TypeScript with Tailwind and shadcn/ui. Design mobile-first for volunteers holding a phone at pickup. Put the next permitted action, lot quantity/unit, declared use-by in local time and custody status above the fold. Display timezone on detailed timelines. Separate custody, sensor quality, connectivity and experimental risk. Label all simulated records and charts “Simulated delivery”. Use “Monitoring — no configured anomaly detected”, “Reading unavailable”, “Warning — inspect conditions”, and “On hold — review required”. Never display a safe-to-eat badge or a freshness percentage.

| Screen | Decision and required content |
|---|---|
| Landing, registration, login, verification, reset | Explain participant roles and email verification. No public addresses. Separate pending verification and suspended states. |
| Donor dashboard and lot form | Create, edit available lot, withdraw before pickup. Inputs mirror API; allow explicit unknown allergens. Pair quantity with unit; show pickup pin with address input, photo preview and field-level errors. History shows actual outcome. |
| Orphanage discovery, requests, receipt | Maintain capacity per unit. List and Leaflet map give approximate distance. Only show actionable request for eligible lots. If another recipient wins, refresh and preserve filters. For receipt show inspection, quantity, use-by, monitoring, OTP resend countdown and separate reject-with-disposition action. |
| Volunteer job board and pickup | Availability switch and service point; claim reserved job. Assigned view shows contact/address, paired device code and checklist. Explain blocked pickup and allow release. Prevent double submission while pending. |
| In-transit view | Foreground-only location sharing starts on explicit consent. Offer stop sharing; on denial explain manual coordination and keep permitted custody actions available. Show last GPS time; label stale after 60 s (draft). Never extrapolate a moving marker. |
| Telemetry and alerts | Recharts time series with capture times, units, gaps for nulls and accessible tabular alternative. Show last capture and receipt, device mode, buzzer and rule version. Hold banner includes cause, owner, time and permitted disposition. Separate acknowledgement, resolution and resume controls. |
| Admin operations | Approval queue, device registry, delivery timeline, alerts, inspection/disposition forms and unit-specific reports. Admin cannot confirm another user’s receipt. |
| Shared inbox and reports | Persistent unread state and links with permission recheck. Explain optional push on user action. Scope reports by role, date and unit. Keep servings and kilograms separate. |

Map requires visible OpenStreetMap attribution and configured tile-provider usage terms. Pre-assignment map must use coarse areas, never an exact pin hidden only by CSS. Provide equivalent list and coordinate/address form when tiles or GPS fail. Stop geolocation watches on completion, logout or consent withdrawal.

## Accessibility and state changes

Target WCAG 2.2 AA on core flows. Semantic landmarks, heading order, labelled controls, keyboard focus, visible errors linked to inputs, sufficient contrast, and text alongside status color. Use confirmation dialogs for terminal actions with lot, quantity and outcome; restore focus when closed. Announce meaningful status changes politely; avoid reading every sensor tick. Layout works at 320 CSS pixels and 200% zoom. Keep tables scrollable or provide card views. Use loading skeletons, actionable empty states, retry with preserved input on transient errors, forbidden screen on 403 and conflict refresh on 409. Offline mode shows cached timestamped data and disables irreversible commands. Reconnect by REST before enabling actions.

## UI-03 dashboard presentation

See [dashboard design and data rules](DASHBOARD_UI.md). Page-limited counts are labelled; quantities retain their units. Unsupported aggregate charts and notifications remain absent.

## Donor dashboard redesign (15 December 2026)

The shared authenticated shell (`DashboardShell`) renames `Profile` to `Settings`, removes `Sign out` from the sidebar and header, displays the authenticated user's `displayName` and initials avatar alongside the notification bell and workspace search (with no role label, dropdown arrow, or top-right settings icon), and moves `Sign out` into Settings (`/account/profile`, `/donor/settings`). On mobile (`< 768px`), the Donor workspace provides a compact forest-green header, native drawer, fixed five-item bottom navigation (`Home`, `Requests`, `Donate`, `Track`, `Settings`), a 2×2 KPI grid, quick actions and recent donation cards prioritized above secondary analytics (`Donation overview`, `Your impact`, `Food types donated`). Local optimized WebP Indian food and community-meal imagery replaces synthetic donor SVG artwork while preserving all existing API contracts, role guards, loading/empty/error states and unit separation.
