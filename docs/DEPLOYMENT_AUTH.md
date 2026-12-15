# FoodGuard production authentication configuration

Render must define these backend variables. Secret values stay in the service environment and are never committed:

```dotenv
NODE_ENV=production
FRONTEND_ORIGIN=https://food-guard-iot.vercel.app
COOKIE_SAME_SITE=lax
JWT_SECRET=<independently generated secret of at least 32 characters>
GOOGLE_CLIENT_ID=<the same web client ID used by Vercel>
DATABASE_URL=<production PostgreSQL URL>
```

Vercel must define the public build variable and redeploy:

```dotenv
VITE_GOOGLE_CLIENT_ID=<the same web client ID used by Render>
VITE_SOCKET_URL=https://food-guard-iot.onrender.com
```

Production frontend requests must use the same-origin `/api` client and the checked-in Vercel rewrite in `vercel.json` (or `frontend/vercel.json` when `frontend/` is the Vercel project root). Do not configure the production client to call Render directly: that makes the HttpOnly `SameSite=Lax` session cookie cross-site. In Google Cloud, add `https://food-guard-iot.vercel.app` under **Authorized JavaScript origins** for the same web client.

`VITE_SOCKET_URL` is only for bearer-token Socket.IO WebSocket traffic, which Vercel's REST rewrite cannot upgrade. Set it to the public Render origin shown above and redeploy the frontend. Keep REST and refresh-cookie traffic on the same-origin `/api` rewrite. The client retains a 30-second REST poll and focus refresh when the socket is unavailable; verify a real production socket connection after deployment.

Keep `COOKIE_SAME_SITE=lax`; do not weaken cookie or CSRF settings to work around a missing deployment origin. `FRONTEND_ORIGIN` must be the exact browser origin with no trailing slash.
