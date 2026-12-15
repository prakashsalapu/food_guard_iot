# Phase 4A backend authentication implementation

Phase 4B is the separate browser authentication client described in [FRONTEND_AUTH.md](FRONTEND_AUTH.md). Backend endpoint behavior below remains unchanged.

The authentication module is in `backend/src/auth/`. It uses bcrypt cost 12, HS256 access JWTs with a 15-minute expiry and pinned issuer/audience, and 7-day opaque refresh tokens stored only as SHA-256 digests in `sessions`. Rotation consumes the old row, creates a new row in one transaction, and revokes the family when a consumed token is reused. Every bearer request rechecks its session and current database role, suspension and verification state. Password changes and admin suspension or reactivation revoke sessions. Refresh cookies are HttpOnly and Secure in HTTPS/production; cookie commands require the configured origin and a session-bound CSRF header. The app accepts only the configured frontend CORS origin.

`JWT_SECRET` must be an independently generated secret of at least 32 characters. Local development has a secret in the ignored backend environment file. Never commit it. `COOKIE_SAME_SITE=none` requires an HTTPS frontend origin. Admin provisioning is an out-of-band CLI using `npm run admin:provision`. It requires an approved development target, email, password, adult contact and service point in private environment variables; it never overwrites an existing account or promotes a participant. No public admin registration exists.

Google ID-token verification uses the official signing-certificate, signature, audience and nonce checks. If a configured HTTP proxy cannot retrieve Google's public signing certificates, the verifier retries that certificate request directly. Local Vite serves `Cross-Origin-Opener-Policy: same-origin-allow-popups` for the Google popup; the sign-in button reports a missing callback after 15 seconds and offers a new attempt.

The backend disables ETags and sends `Cache-Control: private, no-store` for versioned API responses. Authenticated inbox and dashboard requests therefore return fresh JSON instead of conditional 304 responses, and browsers do not retain private API data in their HTTP cache.

`GET /api/v1/auth/csrf` returns 204 with no body and clears a stale refresh cookie when the browser has no usable session. It returns 200 with a session-bound CSRF token for a valid refresh cookie. An untrusted Origin still receives 403. Refresh, logout and protected resource guards retain their existing authorization checks.

## Registration contract decision

The original register request contained only email, password, role and display name, while the schema requires `profiles.adult_contact` and `profiles.service_point`. The owner approved adding required `adultContact` and `servicePoint` to registration on 28 November 2026. The user and profile now commit atomically, and the API contract has been updated. New accounts receive a 201 response with an authenticated session; duplicate email attempts return a generic 202 receipt without creating or signing in an account. No database migration was needed. Email verification and password-reset workflows were excluded by the Phase 4 request; new password accounts remain unverified until a separate verification process is available.

## Participant access update — 14 December 2026

Account review no longer gates public participants. New donor, orphanage and volunteer registrations are stored as APPROVED; verified legacy PENDING participants are also operational. New APPROVED public participants can operate while their email remains unverified; legacy PENDING participants still require verified email, and suspended accounts remain restricted. Administrators still require verified email. Administrator accounts still require separate provisioning and APPROVED status. The existing approval database enum and API field remain for compatibility and suspension/reactivation; the admin update endpoint no longer accepts PENDING. No data migration or existing account update is required.

## Verification limits

Tests cover schema rejection, token validation and expiry, ownership utility, unauthenticated access, origin rejection and rate limiting over HTTP. The owner approved an isolated schema on the configured database for integration tests. `npm run test:auth:isolated` with `PHASE4_TEST_SCHEMA_APPROVED=yes` creates a random schema, applies the existing reviewed migration SQL with an explicit extension search path, exercises real HTTP and database behavior, and removes only its own schema. The tested checks are recorded in `PROGRESS.md`. Prisma CLI migration deployment in an isolated schema failed at geography type resolution (`P3018`, SQLSTATE 42704); the test runner applies the unchanged SQL on an explicitly scoped PostgreSQL connection. The pending spatial-index migration in the application schema remains untouched.

## Registration validation and Postman

The canonical route is `POST /api/v1/auth/register`; `POST /api/auth/register` redirects with status 307 and preserves the body. Send JSON with `email`, `password`, `role`, `displayName`, `adultContact`, and `servicePoint: {lat,lng}`. The former `name` key is rejected. All three public roles use the same required registration fields and the shared `profiles` table. Orphanage `capacities` and volunteer `available` are managed later through `PATCH /me/profile`.

Validation errors include a `details` array of field names and safe messages. For the reported `{name,email,password,role}` body, the response identifies missing `displayName`, `adultContact`, `servicePoint`, and unknown `name`. `email` must be valid and no longer than 320 characters; it is trimmed and lowercased. Passwords need at least 8 characters and at most 72 UTF-8 bytes. `displayName` is a nonempty trimmed string up to 160 characters. `adultContact` stores a phone number of 7 to 15 digits. `lat` and `lng` must be finite numbers in [-90,90] and [-180,180]. Only DONOR, ORPHANAGE and VOLUNTEER can register publicly. The API never returns a submitted password in validation details.
