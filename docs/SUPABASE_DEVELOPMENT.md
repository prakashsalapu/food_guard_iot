# Separate Supabase development environment

This procedure creates a separate database and four application accounts. It
does not change Render, Vercel, the existing backend `.env`, or production data.
Do not use the application's broad development seed: it creates additional
accounts, simulated devices and sensor readings that are outside this test.

## 1. Create the project

In the Supabase dashboard, create a **new project** named `foodguard-development`.
Choose a region, generate a unique database password, and wait for provisioning.
Do not restore a production backup. Record the new project reference from its
dashboard URL. It must differ from the existing production-classified reference
`azpwhfvzhtzfntdenclp`.

Open **Connect**, choose **Session pooler**, and copy the PostgreSQL URI. Replace
the password placeholder with the URL-encoded database password. Session mode
uses port 5432 and is suitable on IPv4 networks and for migrations. A direct
connection is also suitable if your machine supports its network requirements.
Do not use the transaction pooler on port 6543 for these migrations.

References: [Supabase connections](https://supabase.com/docs/guides/database/connecting-to-postgres)
and [Prisma setup](https://supabase.com/docs/guides/database/prisma).

## 2. Store separate local settings

Create `backend/.env.e2e.local` privately; this filename is already gitignored.
Use the **new project's** session-pooler URI for both URLs below. Never paste
passwords or complete connection strings into chat or commit them.

```dotenv
NODE_ENV=development
PORT=5001
FRONTEND_ORIGIN=http://localhost:5174
DATABASE_URL="postgresql://postgres.NEW_PROJECT_REF:URL_ENCODED_PASSWORD@NEW_PROJECT_SESSION_POOLER_HOST:5432/postgres"
DIRECT_URL="postgresql://postgres.NEW_PROJECT_REF:URL_ENCODED_PASSWORD@NEW_PROJECT_SESSION_POOLER_HOST:5432/postgres"
JWT_SECRET=REPLACE_WITH_A_NEW_RANDOM_SECRET_AT_LEAST_32_CHARACTERS
JWT_ISSUER=foodguard-development
JWT_AUDIENCE=foodguard-development-api
COOKIE_SAME_SITE=lax
MATCH_RADIUS_M=5000
DEVICE_ENVIRONMENT=PHYSICAL
FCM_ENABLED=false
DATABASE_POOL_MAX=5
DATABASE_CONNECT_TIMEOUT_MS=10000
```

For image and address testing, add dedicated development Cloudinary credentials
and a development Geoapify key to this same file:

```dotenv
CLOUDINARY_CLOUD_NAME=YOUR_DEVELOPMENT_CLOUD
CLOUDINARY_API_KEY=YOUR_DEVELOPMENT_KEY
CLOUDINARY_API_SECRET=YOUR_DEVELOPMENT_SECRET
GEOCODING_BASE_URL=https://api.geoapify.com/v1/
GEOCODING_API_KEY=YOUR_DEVELOPMENT_GEOAPIFY_KEY
```

Omit optional provider lines until configured; empty values fail validation.
Leave SMTP, Firebase credentials and Google authentication unset unless separate
development integrations are intentionally configured. Email/password login is
sufficient for these four accounts. No Supabase Auth accounts are needed:
FoodGuard implements its own authentication in PostgreSQL.

## 3. Verify the target and apply existing migrations

In a **new PowerShell terminal**, run:

```powershell
Set-Location C:\Users\praka\Documents\webDevelopment\FoodDon\backend
$env:DOTENV_CONFIG_PATH = (Resolve-Path .env.e2e.local).Path
$env:DOTENV_CONFIG_OVERRIDE = 'true'
node -r dotenv/config -e "const a=new URL(process.env.DATABASE_URL);const b=new URL(process.env.DIRECT_URL);if([a,b].some(u=>u.toString().includes('azpwhfvzhtzfntdenclp')||u.toString().includes('NEW_PROJECT')||u.port!=='5432'))throw Error('Target verification failed');if(a.username!==b.username||a.hostname!==b.hostname||a.pathname!==b.pathname)throw Error('URLs must identify the same development target');console.log({host:a.hostname,database:a.pathname,projectReference:a.username.replace(/^postgres\./,'')});"
```

Compare the printed project reference with the **new project's** dashboard. Stop
if it is not an exact match. Supabase projects can share pooler hostnames and the
database name `postgres`; hostname/database name alone do not establish isolation.
The placeholder checks are supplementary, not proof that a target is development.

Only after this comparison, run:

```powershell
npx prisma migrate deploy
npm run prisma:generate
npm run prisma:status
```

The repository currently contains 12 migrations. The first installs `postgis`
and `btree_gist`; use the new project's extension-capable migration identity.
Do not preinstall PostGIS into another schema, run `migrate reset`, use `db push`,
or generate a replacement initial migration. If migration deployment fails, stop
and inspect its error rather than altering migration history.

## 4. Provision only the development administrator

Add these lines privately to `backend/.env.e2e.local`, using the **new** URI's
pooler hostname and database name:

```dotenv
PROVISION_DATABASE_HOST=NEW_PROJECT_SESSION_POOLER_HOST
PROVISION_DATABASE_NAME=postgres
ADMIN_EMAIL=admin.e2e@example.invalid
ADMIN_PASSWORD=REPLACE_WITH_A_UNIQUE_DEVELOPMENT_PASSWORD
ADMIN_DISPLAY_NAME=FoodGuard E2E Admin
ADMIN_ADULT_CONTACT=9000000001
ADMIN_LAT=17.783436
ADMIN_LNG=82.780013
```

In the terminal from step 3:

```powershell
npm run admin:provision
npm run dev
```

The existing provisioner creates a verified, approved administrator and records
an audit entry. It does not overwrite an existing account's password. Backend
startup on port 5001 starts background workers **only against this new target**.

## 5. Start a separate frontend

In another **new PowerShell terminal**:

```powershell
Set-Location C:\Users\praka\Documents\webDevelopment\FoodDon\frontend
$env:VITE_API_URL = 'http://localhost:5001/api'
$env:VITE_SOCKET_URL = 'http://localhost:5001'
npm run dev -- --port 5174 --strictPort
```

Confirm `/health/ready` on port 5001 returns 200 and browser API requests go to
port 5001, never port 5000 or the Render hostname. Existing localhost:5173 tabs
remain attached to the previous environment; do not repurpose them by reloading.

## 6. Create the other three accounts and isolate all four browser sessions

Use four separate Playwright browser contexts, one per role, each opening
`http://localhost:5174`. Contexts must not share cookie/storage state. Tabs in
one context share the rotating refresh cookie and cannot preserve independent
role identities reliably after refresh. Allow manual authentication.

With Chrome remote debugging already available on port 9222, run this in a
third PowerShell terminal from `frontend`. It opens four isolated windows and
keeps the connection alive for manual registration/sign-in and later testing:

```powershell
@'
import { chromium } from '@playwright/test';
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
for (const [role, path] of [
  ['Admin', '/admin/login'],
  ['Donor', '/register/donor'],
  ['Orphanage', '/register/orphanage'],
  ['Volunteer', '/register/volunteer'],
]) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://localhost:5174' + path);
  console.log(role + ' development context ready.');
}
console.log('Keep this terminal running while testing. Ctrl+C ends the runner.');
setInterval(() => {}, 60000);
'@ | node --input-type=module
```

Sign in as the provisioned administrator at `/admin/login`. In the other contexts
use the application's normal registration pages:

| Page | Email | Display name | Synthetic service point |
| --- | --- | --- | --- |
| `/register/donor` | `donor.e2e@example.invalid` | Donor Doom E2E | 17.783436, 82.780013 |
| `/register/orphanage` | `orphanage.e2e@example.invalid` | Orphan Dune E2E | 17.793298, 82.800350 |
| `/register/volunteer` | `volunteer.e2e@example.invalid` | Volunteer Veerayya E2E | 17.790075, 82.790406 |

Use unique development passwords, synthetic contact numbers of 7–15 digits,
confirm the service point with the map, and explicitly accept the policies.
Public registration currently creates approved participants; email verification
is not required for their operational workflows. Verify the actual registered
points remain within 5000 m, since map selection may differ from the table.

In **Orphan Dune E2E's development profile only**, set maximum capacity to
**100 servings and 50 kg**. Confirm reserved capacity starts at zero. Set the
development volunteer available. These are synthetic test declarations and must
never be copied into the production account.

## 7. Resume the workflow verification

Test creation, real development-provider image upload, editing, cancellation,
nearby discovery, notifications, full-lot reservation, reserved-capacity changes,
over-capacity rejection, volunteer claim/release/reclaim, directions and maps,
authorization, refresh/re-login, pagination, and all six requested viewport widths.
Record IDs and results in `PROGRESS.md`. Cancellation should restore reserved
capacity, and servicing multiple units must keep servings separate from kilograms.

Keep `DEVICE_ENVIRONMENT=PHYSICAL`. Disconnected hardware must not block donation,
reservation or volunteer assignment. Existing pickup requires an enabled paired
device and an applicable monitoring rule; successful receipt/resume requires
complete current monitoring. Record those transitions as hardware-blocked when
their requirements cannot be met. Do not invent readings, simulated custody or
receipt evidence to force a completed delivery. Browser GPS is also limited to
the states authorized by the existing backend lifecycle.

No new development database, migration, account, capacity, or deployment has been
created by writing this guide. Supply the new project reference and configure its
private local connection file before execution continues.
