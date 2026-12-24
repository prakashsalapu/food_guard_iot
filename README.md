# FoodGuard

Phase 2 initializes the web client, API and isolated simulator. Use Node.js 22 LTS (tested with 22.17.0) and npm. Each directory has its own lockfile.

Phase 3 adds Prisma/PostgreSQL architecture. See the [database implementation guide](docs/DATABASE_IMPLEMENTATION.md) for configuration, migrations and pending live verification. No database has been migrated yet. Run `npm run prisma:generate` after backend installation before development; builds and type checking generate the client automatically. `/health/ready` separately reports database connectivity, returning 503 when unavailable.

For an existing local checkout, start the API and frontend together from the repository root with `npm --prefix backend run dev:local`. Keep that terminal open while using FoodGuard. Restart this command after backend source changes. The frontend still updates live.

For first-time setup, in separate terminals:

```powershell
cd backend
Copy-Item .env.example .env
npm ci
npm run dev
```

```powershell
cd frontend
Copy-Item .env.example .env
npm ci
npm run dev
```

Open http://localhost:5173. The page checks http://localhost:5001/api/health every 30 seconds and offers retry after failure. The API also exposes /health/live; neither endpoint establishes database or broker readiness.

```powershell
cd simulator
npm ci
npm run dev
```

The simulator validates its configuration and exits without connecting to a broker. For each application, `npm run lint`, `npm run typecheck`, and `npm run build` perform local checks; `npm start` runs the compiled backend or simulator after building. Frontend configuration includes shadcn/ui conventions; components can be added when needed. No business workflows are implemented.

Development defaults to API port 5001 and frontend port 5173. Explicit process variables override the backend and frontend `.env` files. `dev:e2e` and isolated test runners require `FG_TEST_DATABASE_URL` and, when needed, `FG_TEST_DIRECT_URL` in the process environment; they refuse targets outside the verified development project and do not load runtime credentials as a fallback. Supply other test credentials explicitly through the process environment. `VITE_API_URL` sets the development API root and Socket.IO derives its origin unless `VITE_SOCKET_URL` is supplied. Production retains the same-origin API rewrite and configured socket destination. Browser fixtures use separate ports 5084/5184. The simulator accepts optional process environment variables and does not require an environment file.
