# Phase 5 frontend foundation

The authenticated application shell in `frontend/src/dashboard/Shell.tsx` uses one role-specific navigation configuration in `navigation.ts`. Routes are generated under the existing authentication and role/operational guards. The native mobile dialog provides focus containment and Escape handling; the profile menu exposes the existing secure logout action. Pending accounts receive only account navigation. Volunteer availability is read from the existing profile endpoint. Admin user management reads `/api/v1/admin/users` with its cursor and remains read-only.

`frontend/src/components/ui/foundation.tsx` supplies cards, buttons, status badges, page headers, tables, pagination, empty/error/loading states, chart containers, metrics and sensor cards. `feedback.tsx` provides native dialog and toast building blocks. Existing React Hook Form input controls remain shared by authentication/profile pages. The shell uses Lucide icons and semantic CSS tokens in `index.css`, with self-hosted Inter. Future sections are explicit unavailable states; no values are presented as real measurements. Backend authorization remains authoritative.

The dashboard is a foundation and does not implement donation, delivery, monitoring or notification services. Native dialog/details are used for the drawer and account menu; no additional shadcn/Radix component package was installed. No dark theme was specified in the UI guidelines. Accessibility beyond the documented checks, including screen-reader and 200% zoom review, remains to be verified.

## Phase 6C food workspaces

Approved donors and orphanages enter through the existing operational route guards. The food module uses the shared Axios account client, private TanStack Query keys, server-validated DTOs, and the Phase 5 form, dialog and feedback components. Donor dashboard totals preserve the unit of each lot. The orphanage dashboard shows actual reserved and maximum capacity per unit.

| Workspace | Routes |
| --- | --- |
| Donor | `/donor/create-donation`, `/donor/donations`, `/donor/donations/:id`, `/donor/donations/:id/edit`, `/donor/history`, `/donor/requests`, `/donor/requests/:id` |
| Orphanage | `/orphanage/nearby`, `/orphanage/donations/:id`, `/orphanage/requests`, `/orphanage/requests/:id`, `/orphanage/allocated`, `/orphanage/received`, `/orphanage/history` |

Donors publish directly to AVAILABLE. The form converts local dates to UTC, validates whole servings and decimal kilograms, and carries the loaded version on edit. An optional photo is previewed locally, uploaded through the API at submission, and read through the owner-authorized photo endpoint. Failed saves and detached photos trigger best-effort deletion. The backend unclaimed-photo cleaner can retry outstanding assets.

Nearby discovery uses the registered service point. The API applies radius, category, unit, quantity and earliest use-by filters and returns cursor pages ordered by approximate distance. Text search covers the pages loaded in the browser. Map rings show rounded distances around the service point. The map requests tiles when opened and retains visible attribution. Manual coordinates and the lot list also work without tiles. [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/)

The full-lot confirmation sends an idempotency key. Acceptance occurs during reservation. The donor can inspect the accepted request or withdraw a pre-pickup lot. The assigned orphanage can release a pre-pickup reservation. Request quantities describe the current lot. Received history selects accepted requests for lots already recorded as distributed, with cursor paging for older entries.

## Public homepage presentation

The public homepage has an isolated presentation system documented in [HOMEPAGE.md](HOMEPAGE.md). Its styles, display font, illustrative product interfaces and Motion animations are scoped to the landing components and preserve the authenticated application foundation.

## UI-03 authenticated dashboard redesign

The forest/cream dashboard shell, role dashboards and shared presentation components are documented in [DASHBOARD_UI.md](DASHBOARD_UI.md).
