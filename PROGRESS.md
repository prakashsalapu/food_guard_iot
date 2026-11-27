# Project status

Baseline date: 27 November 2026. Source: FoodGuard_SRS(2).docx, version 1.0, draft for stakeholder approval. Stage: specification drafted; approval pending.

| Deliverable | Current evidence | Status |
|---|---|---|
| Product and architecture | SRS.md maps FR-01–25, NFR-01–10 and AT-01–07. ARCHITECTURE.md defines one backend and its adapters. | Draft |
| Data and transport | DATABASE.md, API.md and IOT_PROTOCOL.md define ownership, concurrency, custody and replay. | Draft |
| Interface, backlog and verification | UI_GUIDELINES.md, TASKS.md, TESTING.md and AGENTS.md define screens, dependencies, gates and contribution rules. | Draft |
| M0 review and machine-readable contract | Decisions D1–D7 await owners; OpenAPI publication is a pre-coding task. | Pending |
| M1–M5 application, simulator, integration and deployment | No application code, migrations, live credentials, test runs or deployment in this delivery. | Pending |

## Decisions proposed in this revision

- Reserve immediately on first eligible request; create AWAITING_CLAIM before assigning a volunteer. Keep cancelled delivery attempts to preserve traceability.
- Separate volunteer release from cancellation of the recipient reservation. Hold resolution and custody resumption require distinct decisions.
- Use one lot, one unit and one terminal outcome. Choose isolated simulation as the demo environment.
- Retirement windows, sampling, time targets, matching radius, OTP policy and demonstration thresholds are draft defaults. Owners and gates are recorded in SRS.md.

## Next review

Project guide and operations should walk through a concurrent claim, a broker failure during transit, an expiry on hold and a recipient rejection. Record decisions against D1–D7; publish OpenAPI before implementation. Qualified review of handling policy is required before any live distribution.

## Evidence register

For future changes append date, task/decision ID, owner, change, test command or review artifact, result and remaining issue. No runtime acceptance gate has passed yet.

## Phase 2 initialization evidence — 27 November 2026

Owner: implementation session. Initialized independent frontend, backend and simulator projects with Node 22.17.0. `npm install` succeeded in each (zero reported audit vulnerabilities). `npm run lint`, `npm run typecheck` and `npm run build` passed in each after fixes. Browser verification at localhost:5173 observed loading, connected with GET /api/health returning 200, and disconnected after stopping the API. `npm start` in simulator initialized and exited without a broker. Frontend Vite build required execution outside the sandbox after a sandbox spawn EPERM.

Remaining: M0 decisions and machine-readable contracts remain pending. This initialization does not complete M1.1: CI, local PostGIS, MQTT and test mail are not configured, and no acceptance gates have been run. Readiness and provider health are not implemented. No business features or cloud resources were added.

## Phase 2 final verification — 27 November 2026

Ran `npm run lint`, `npm run typecheck`, and `npm run build` independently in all three applications: all passed. Frontend build initially hit sandbox `spawn EPERM` and passed outside the sandbox. Vite started on port 5174 because 5173 was already occupied; the existing frontend on 5173 displayed connected against the live API. A browser-injected connection refusal produced the disconnected state and retry control without stopping the existing service. Backend startup logged port 5000; GET /api/health returned 200. Allowed-origin response carried the configured CORS origin; an unapproved origin received the configured origin rather than a matching one. Unknown API route returned 404 NOT_FOUND; malformed JSON returned 400 VALIDATION_ERROR with request ID through centralized error handling. Invalid PORT and FRONTEND_ORIGIN and blank SIMULATOR_NAME each exited nonzero; the simulator started and exited successfully without a broker. All three lockfiles exist; `git ls-files --cached -- '*env*'` listed no tracked environment files. No source changes were required. This verifies the initialization only, not outstanding M0/M1.1 gates.
