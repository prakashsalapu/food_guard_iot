# FoodGuard

Phase 2 initializes the web client, API and isolated simulator. Use Node.js 22 LTS (tested with 22.17.0) and npm. Each directory has its own lockfile.

In separate terminals:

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

Open http://localhost:5173. The page checks http://localhost:5000/api/health every 30 seconds and offers retry after failure. The API also exposes /health/live; neither endpoint establishes database or broker readiness.

```powershell
cd simulator
Copy-Item .env.example .env
npm ci
npm run dev
```

The simulator validates its configuration and exits without connecting to a broker. For each application, `npm run lint`, `npm run typecheck`, and `npm run build` perform local checks; `npm start` runs the compiled backend or simulator after building. Frontend configuration includes shadcn/ui conventions; components can be added when needed. No business workflows are implemented.
