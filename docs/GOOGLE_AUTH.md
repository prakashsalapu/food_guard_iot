# FoodGuard Google sign-in (UI-02B)

## Configure local development

1. In Google Cloud Console, select the development project in the project picker, or choose **New project**, create it, and select it. Open **Google Auth Platform â†’ Branding**. Choose **Get started** if prompted. Enter FoodGuard as the app name, a monitored support email, and a developer contact email. Save the configuration. [Google Auth Platform setup](https://developers.google.com/workspace/guides/configure-oauth-consent)
2. Under **Audience**, choose **External** for public FoodGuard participants. **Internal** limits access to the project's Workspace organization. For an external project in testing, add the intended testers under **Test users** when applicable. Under **Data Access**, use only basic OpenID profile and email identification. This flow requires no Google service API or offline grants. [Google consent configuration](https://developers.google.com/workspace/guides/configure-oauth-consent)
3. Under **Clients â†’ Create client**, choose **Web application** and name it FoodGuard development. In **Authorized JavaScript origins**, add both `http://localhost` and `http://localhost:5173`. Save the client. Leave **Authorized redirect URIs** empty. GIS delivers the ID token to the JavaScript popup callback on the page that rendered the button. Port 5000 serves FoodGuard's API. The `/register/google` route collects FoodGuard profile details after credential exchange. [Google web client setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
4. Copy the published **Client ID** into both private local environment files. The same value must appear in each. The placeholders below illustrate the expected configuration.

   ```dotenv
   # backend/.env
   GOOGLE_CLIENT_ID=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com
   FRONTEND_ORIGIN=http://localhost:5173

   # frontend/.env.local
   VITE_GOOGLE_CLIENT_ID=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com
   VITE_API_URL=http://localhost:5000/api
   ```

5. Keep the existing backend database and JWT configuration. On a new environment, install the locked dependencies, generate the Prisma client, and deploy reviewed migrations to the intended database. Restart the API and Vite (`npm run dev` in each project). Open `http://localhost:5173/login` using that exact hostname. The popup flow uses only the public web client ID. A client secret has no role in either environment.

## What participants see

- A returning linked participant signs in by Google subject. The backend checks the current account before issuing a FoodGuard session. Eligible accounts reach their own dashboard. Pending accounts reach account status and can manage their profile. Suspended accounts cannot sign in.
- A matching password account gets an explicit **Link account and sign in** step for the Google-verified email. FoodGuard pins the target user on the server and verifies their current password. A different Google identity already linked to the account causes a conflict.
- A new participant selects donor, orphanage, or volunteer, or continues with the role they selected earlier. They review the provider email, edit the prefilled display or organization name, enter a phone number and explicitly choose a service point. Submission commits the complete profile, user, identity and FoodGuard session together. Verified public participants can enter their dashboards immediately. Google-only users have a null password hash.
- Google must attest a verified email in every credential. FoodGuard records local email verification for Gmail and Google-hosted Workspace addresses. A third-party address without a hosted-domain claim retains pending local email verification. FoodGuard's separate email-verification delivery workflow is still unavailable. A subsequent Google email change preserves the original FoodGuard account association through the stable subject. [Google email authority and subject guidance](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)
- If the chooser closes or a browser blocks it, the participant can use the persistent **Continue with Google** button. GIS's button callback supplies successful credentials. FoodGuard leaves cancelled attempts unsigned and provides a retry without claiming Google reported a cancellation. Missing client configuration leaves password authentication available.

## HTTP and session behavior

Use `/api/v1/auth/google` as the prefix. Each route checks the configured frontend Origin and is rate limited. Responses use `Cache-Control: no-store`. All calls after start require both the scoped HttpOnly `fg_google` browser cookie and the matching `X-Google-Flow` header.

| Method | Path | Request | Success under `data` |
|---|---|---|---|
| POST | `/start` | `{}` | `{flowId, nonce, clientId}` and a fresh ten-minute cookie |
| POST | `/credential` | `{credential}` | `{step: "authenticated", accessToken, csrfToken, user}` and refresh cookie, or `{step: "link" \| "onboard", email, displayName}` |
| GET | `/context` | Browser binding | Current verified continuation and prefills after a reload |
| POST | `/link` | `{password}` | Authenticated FoodGuard session |
| POST | `/register` | `{role, displayName, adultContact, servicePoint: {lat,lng}}` | Authenticated FoodGuard session |

The API verifies the signature with Google's rotating public certificates, checks the configured audience, issuer, expiration, subject, verified email and request-specific nonce, and checks the authorized presenter when supplied. It atomically claims the challenge across workers and gives an unfinished verified continuation ten minutes to complete. Register/link consumes the continuation with its database transaction. A new attempt in another tab replaces the browser cookie. A mismatched or expired attempt must restart. The browser keeps only a flow identifier and optional public role in navigation state. Provider tokens, passwords and profile details stay out of URLs and browser storage.

FoodGuard's API accepts its own access JWTs. The existing HttpOnly refresh cookie, session-bound CSRF header, refresh rotation, replay-family revocation, logout and backend operational guards apply to these sessions. Google token verification errors return sanitized messages.

## Production

Use a production Google Cloud project and web client. Set production branding, support contacts, authorized domains, homepage, privacy policy and terms URLs as applicable. Configure the audience for release, publish it and complete any verification Google requests. Add each actual HTTPS frontend origin under **Authorized JavaScript origins**. Configure the production client ID in both deployments, rebuild the frontend and restart the API. Set `FRONTEND_ORIGIN` to the exact frontend origin and `VITE_API_URL` to the deployed API root. Prefer same-site HTTPS frontend and API hosts compatible with FoodGuard's existing refresh-cookie policy. [Google production setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)

On the frontend host, allow the GIS client script, frames, styles and connections in any deployed CSP. Where popup isolation headers are configured, support `same-origin-allow-popups` for non-FedCM popup browsers. Keep the API's existing origin and CSRF validation. Allow the backend to retrieve Google's public signing certificates over HTTPS. [Google CSP and popup guidance](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)

## Verification

Backend unit tests sign test tokens with a generated RSA key and replace only Google's certificate lookup. The isolated PostgreSQL/HTTP suite runs against a disposable schema and exercises real database constraints, sessions and access checks. Frontend component tests replace the GIS chooser and API responses. The UI-02A browser suite explicitly selects the missing-client-ID configuration. The UI-02B Edge test intercepts the SDK and API, exercises the real frontend transport, reloads the verified continuation and checks the bearer token on the account-status request.

After configuring a real client, open sign-in in a fresh browser, cancel once, then choose a real test identity. Check signup from both account selection and a role-specific page, dashboard access for a verified participant, logout and repeat sign-in. Use a matching password test account to check explicit linking. Results from local signing keys or a test chooser do not establish live Google acceptance.

## Vercel/Render production cookie fix — 14 December 2026

Observed public deployment `https://food-guard-iot.vercel.app` calling `https://food-guard-iot.onrender.com/api` from its built JavaScript. Render returned 200 from `/health/ready`; CORS preflight for the Vercel origin returned 204 with credentials allowed. A new `POST /api/v1/auth/google/start` returned `fg_google` with `Secure; HttpOnly; SameSite=Lax`. Because the two hosts are on different sites, a browser does not send that cookie with the cross-site credential POST. The backend then returns `GOOGLE_BINDING_INVALID` (403) with the exact “browser could not restore the sign-in attempt” text seen in the screenshot. An unauthenticated `/auth/csrf` 401 is expected before login. The GIS duplicate-initialize and COOP console messages are separate from this binding failure.

The production frontend now uses relative `/api`; local Vite development still uses `VITE_API_URL`. Vercel configurations in the repository root and `frontend/` (whichever is the configured Vercel project root) rewrite `/api/:path*` to the existing Render API, disable rewrite caching, and fall back to `/index.html` for React Router paths. The proxy keeps the browser's request on the Vercel site, so the existing Lax auth cookies can be sent without enabling third-party cookies. A direct request to deployed `/login` currently returns 404; the SPA rewrite addresses that too. No Google client ID, credential, database or backend auth guard was changed.

Verification: frontend lint and typecheck passed; 48 unit tests passed; production build passed with existing upstream Zod and chunk-size warnings. The built JavaScript no longer contains the direct Render API URL and does contain the same-origin `/api` root. Both Vercel configuration files parse and have the API rule before the SPA fallback. Live post-deploy verification is pending because this workspace has no Vercel CLI, project link or deployment connector and no deployment was issued. After publishing, verify `/login` and `/api/health` on Vercel, then start Google sign-in and confirm that `fg_google` is stored on the Vercel host and sent to `/api/v1/auth/google/credential`.
