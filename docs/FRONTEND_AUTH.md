# Phase 4B frontend authentication

UI-02B adds Google sign-in to the public auth pages and the browser-bound continuation at `/register/google`. See [Google authentication and configuration](GOOGLE_AUTH.md).

UI-02C adds explicit browser-location permission and confirmed map selection to registration, Google onboarding and profile editing. See [location onboarding](LOCATION_ONBOARDING.md).

Phase 4A is the existing backend authentication implementation documented in AUTH_IMPLEMENTATION.md. Phase 4B adds the browser client; it does not implement Phase 5 or complete the broader SRS identity milestone (email verification delivery, password reset and authorized sockets are separate work).

## Routes and account eligibility

The existing landing page and independent `/api/health` query remain at `/`. Public routes are `/login`, `/register` (account selection), and `/register/donor`, `/register/orphanage`, `/register/volunteer`. Unknown registration roles return to selection; no public admin registration exists.

Authenticated account routes are `/account/profile`, `/account/profile/edit`, `/account/password` and `/account/status`. Account-status content distinguishes email verification from pending approval. The backend rejects suspended logins with its existing generic invalid-credentials response, and invalidates suspended sessions; the client preserves that policy rather than exposing account existence. Pending users may manage their own profile as permitted by the backend.

`RequireAuth` waits for initialization before redirecting an anonymous visitor to `/login`. `RequireRole` checks the current server-provided role and requires verified email plus APPROVED status. It sends cross-role visitors to `/unauthorized` and ineligible users to `/account/status`. The four `/{role}/dashboard` routes contain explicitly labelled placeholders only. The account layout rechecks `/me` on entry, focus and every 60 seconds. Backend authorization remains authoritative on every request.

## Contracts and forms

`src/auth/contracts.ts` defines strict request validation and runtime response validation based on the actual backend routes and schemas. React Hook Form with Zod resolvers provides labelled fields, input errors, password visibility controls and disabled pending submits. Server VALIDATION_ERROR details are mapped only onto known form fields. Passwords preserve whitespace and enforce the backend's 12-character / 72-UTF-8-byte registration and new-password limits. Empty coordinates are rejected instead of becoming zero.

Registration sends email, password, public role, displayName, adultContact and servicePoint. A generic 202 notice does not claim an account was created or verified. Profile changes send only approved fields: common contact/location fields, volunteer availability, or orphanage capacity maxima separated by unit. Reserved capacity is read-only. A password change revokes all sessions and returns to login. Session revocation has an inline confirmation and rechecks the current session afterward; the API does not identify device, browser or current-session metadata, so none is invented.

The existing `VITE_API_URL` represents the API root, for example `http://localhost:5000/api`; an explicit `/api/v1` root is also accepted. Auth requests use the canonical versioned paths:

| Method | Path |
|---|---|
| POST | `/api/v1/auth/register`, `/api/v1/auth/login` |
| GET | `/api/v1/auth/csrf` |
| POST | `/api/v1/auth/refresh`, `/api/v1/auth/logout` |
| GET | `/api/v1/me`, `/api/v1/me/profile`, `/api/v1/me/sessions` |
| PATCH | `/api/v1/me/profile` |
| POST | `/api/v1/me/change-password` |
| DELETE | `/api/v1/me/sessions/:id` |

Verification/reset endpoints listed as future contracts in API.md are not implemented by the backend and are not called or simulated by this client.

## Session and privacy boundaries

Zustand holds the user summary, role/approval/verification, access token, CSRF token, initialization, loading and error state entirely in memory. Neither browser storage nor URLs contain tokens. Axios uses credentialed requests and injects the current bearer token for account endpoints. The browser alone manages the HttpOnly refresh cookie.

On reload the client obtains `/auth/csrf` with the cookie, then posts `/auth/refresh` with X-CSRF-Token. The same bootstrap is performed inside the cookie lock before rotations and logout, because another tab may have rotated the cookie. Backend FRONTEND_ORIGIN must exactly match the Vite/browser origin; do not relax CORS, CSRF or cookie policy to fix a mismatch. Production requires HTTPS; genuinely cross-site deployments must configure the existing Secure/SameSite policy and verify third-party-cookie restrictions separately.

Within a document, refresh is single-flight. Web Locks serialize rotating-cookie operations across tabs in supported secure browser contexts (HTTPS or localhost). Session operations fail closed with a browser-support message if Web Locks are unavailable. BroadcastChannel carries sign-out events only, never credentials. A late 401 for an older bearer uses the already-rotated token. Account requests retry at most once after an authentication 401, which occurs before these handlers execute. Wrong-current-password responses are not automatically repeated. Network errors, 403s, 429s and other failures do not trigger blind retries. Logout network failure remains visible and retryable rather than claiming server-side sign-out succeeded.

Sign-out, expiration, password change and account replacement cancel and clear the query cache. A session generation check discards private responses that arrive after the active account changes and prevents previous-account submissions from being replayed under the replacement identity. Account content remounts when the user ID changes, so old form values cannot remain mounted. Initialization network/origin failures show a retry state; they are not mistaken for an anonymous session. The public landing page stays available so its existing disconnected/retry health state still works.

## Verification workflow

From `frontend`: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. Strict type checking includes unit tests, browser tests and their configurations. Unit tests use transport fixtures only in test files; production code always calls the real API.

For actual PostgreSQL/HTTP/browser checks, run from `backend` with explicit isolated-test authorization:

```powershell
$env:PHASE4B_TEST_SCHEMA_APPROVED = 'yes'
npx tsx scripts/verify-frontend-auth.ts
```

The runner requires the privately configured development DATABASE_URL and a locally installed Microsoft Edge browser. It refuses production-labelled targets, creates a random `fg_frontend_verify_*` schema, applies the existing migration SQL on a scoped search path, creates synthetic adult accounts with a random password, and runs Playwright against the unchanged Express app on port 5084 and Vite on 5184. Credentials pass to the child process only through its environment. Traces, screenshots and video are disabled to avoid retaining credentials; generated test output is ignored by Git. Each group uses a fresh API process and schema to stay within the real in-memory rate limits. Security controls are not disabled. Finally it closes the API and pool and removes only its own generated schema. No application schema, migration status, existing account or unrelated record is modified.

This suite is intentionally separate from a developer's normal servers and should be run through the isolated runner, not against application accounts. A machine kill or crash can prevent finally cleanup; inspect for only the runner's generated schemas before any explicitly authorized cleanup. Results and remaining acceptance limits are recorded in PROGRESS.md.

## UI-02A public authentication redesign

The public sign-in, role-selection and role-specific registration pages now share the split-panel presentation documented in [AUTH_UI.md](AUTH_UI.md). The underlying authentication API, strict production schemas, in-memory store, secure cookie/CSRF handling, route guards and dashboard redirection are unchanged.

Registration uses Account, Details, Location and Review steps with client-only password confirmation. Manual coordinate inputs are removed from public registration; the reusable location selector requires an explicit map pin and never supplies a default service point. Browser geolocation remains deferred to UI-02C. Google controls show a disabled, honest unavailable state pending UI-02B. No recovery or public administrator registration route was added. Existing authenticated profile editing remains outside this visual milestone.

## Temporary local dashboard access

For the current development session, `backend/.env` may set `DEV_SKIP_APPROVAL=true` with `NODE_ENV=development`. Verified pending donor, volunteer and orphanage accounts then receive `operational:true` in login, refresh and `GET /me` responses, and route directly to their dashboards. This does not update database approval values. Suspended and unverified accounts stay restricted. Production and test startup reject the flag when it is true. Remove the setting or change it to false to restore the normal approval workflow.
