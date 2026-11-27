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

## Phase 3 database architecture — 27 November 2026

Owner: implementation session; scope authorized by the Phase 3 request. Implemented M1.2 persistence code against the supplied database specification without treating outstanding M0 decisions as resolved. Added 22 Prisma models, 12 approved enums, UUID/timestamptz keys and fields, business-history RESTRICT FKs, disposable-secret cascades, composite ownership/assignment FKs, telemetry deduplication, query/retention indexes, PostGIS geography and parameterized matching utilities. Three migrations contain extension installation, generated relational DDL and reviewed custom SQL for partial uniqueness, device interval exclusion, quantity/sensor checks and immutable audit/rule updates. Added validated database configuration, reusable Prisma/pg adapter client, bounded pool lifecycle/shutdown and database readiness; Phase 2 liveness remains available without database credentials. Updated environment templates, ignore rules, dependency lockfile and [database implementation guide](docs/DATABASE_IMPLEMENTATION.md).

Compatibility: npm registry reported latest Prisma as an 8.0 release candidate; selected stable Prisma/client/adapter 7.10.1, pg 8.23.1 for Node 22.17.0 and TypeScript 5.9.3. Backend now requires compatible Node 22.12+ or 24. Scoped Effect 3.22.5 override resolves the three transitive audit findings observed on initial installation; subsequent installation audit reported zero vulnerabilities.

Verification executed:

- `npx prisma format`, `npm run prisma:validate`, `npm run prisma:generate`: passed after adding the composite unique tuple Prisma requires for the one-to-one request relation.
- `npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script --output prisma/migrations/202611270001_initial/migration.sql`: generated SQL offline; required approved execution outside the sandbox after `spawn EPERM`. Inspected generated DDL, FK actions and custom SQL. No migration application command was run.
- Backend `npm run lint`, `npm run typecheck`, `npm run build`: passed. Strict checking includes scripts, tests and Prisma configuration through an additional check-only tsconfig.
- `npm test`: seven passed, one PostgreSQL integration test skipped because explicit test credentials were absent. Initial sandbox run was blocked by child-process `EPERM`; approved rerun executed successfully. Tests cover sanitized configuration failures, shadow-target separation, coordinate order/SRID query construction, input rejection, parameter binding, matching eligibility and live HTTP liveness/CORS/404/malformed-JSON behavior. Readiness returned 503 without a database URL.
- `npm run prisma:status`: failed with `Connection url is empty`. `npm run db:check`: first blocked by sandbox spawn restrictions; approved rerun exited nonzero because DATABASE_URL was absent. These are blocked database checks, not successful connectivity or migration evidence.
- Editor diagnostics reported no errors; `git diff --check` passed. Environment secrets and generated client output are ignored; example configuration remains visible to Git.

Remaining: DATABASE_URL, DIRECT_URL and SHADOW_DATABASE_URL were all absent; no confirmed development database identity or extension/migration permissions were available. No database objects were modified. M1.2 is **implemented but not live-verified**, not complete: fresh rebuild, migration status on a real server, PostGIS unit/boundary execution, constraints and competing transactions, and connected-pool shutdown remain pending. The opt-in rollback-only PostgreSQL integration suite is prepared but unexecuted. Future domain transactions must enforce role/authorization, custody, legal transitions, capacity and full-lot quantity reconciliation as specified. No authentication, donation APIs, dashboards, MQTT ingestion or next milestone was implemented.

## Phase 3 connection configuration correction � 27 November 2026

Diagnosed Prisma's empty connection URL: DATABASE_URL was configured in the frontend environment rather than the backend environment loaded by Prisma. Moved the existing secret to the ignored backend environment without displaying its value. Ran the read-only command npx prisma migrate status; the sandbox initially blocked the schema engine with EPERM, and the approved rerun connected successfully and reported all three migrations pending (exit code 1 for pending migrations). No migrations were applied. This supersedes the earlier missing-DATABASE_URL blocker; confirmation of the development target and live migration/integrity verification remain outstanding.

## Development seed preparation - 27 November 2026

Implemented a Prisma 7 `migrations.seed` command and TypeScript development fixture script using bcrypt cost 12, deterministic IDs, one transaction, an advisory lock and immutable completion marker. The fixture is fictional and explicitly simulated. It rejects non-development environments, missing/invalid password, mismatched exact host/database name and production labels before any write. It also requires all three migrations to be applied and verifies seeded counts, request/delivery relationships, geography SRID, assignment/telemetry intervals and waste quantity reconciliation before commit. The planned fixture contains 14 accounts/profiles (one admin, five donors, three orphanages, five volunteers), six capacities, 10 donations, five requests with five corresponding deliveries, three virtual devices/closed assignments, 100 simulated readings, four DEMO-1 rules, two alerts, five notifications, three waste records and seven audit events. Two request/delivery pairs are cancelled historical attempts; the approved SRS requires their delivery rows to be retained. The requested five requests/three deliveries conflicts with this binding workflow, so a choice of counts was requested and is pending.

Verification: `npm run lint`, `npm run typecheck`, `npm run build`, and `npm run prisma:validate` passed. `npm test`: nine passed, one PostgreSQL test skipped without dedicated test credentials. Read-only database preflight returned database `postgres`, schema `public`, both required extensions present and a Prisma migration table. Prior `npx prisma migrate status` reported all three migrations pending. `npx prisma db seed` and `npm run prisma:seed` both reached the configured script and exited nonzero under the missing seed password/explicit target settings; **zero fixture records were inserted**. The target's development-only identity is not yet confirmed. No migration was applied and no database write was attempted. Database execution and read-back count verification remain pending target confirmation, migration completion and privately configured `DEV_SEED_PASSWORD`.

## Phase 3 final verification — 27 November 2026

Read-only verification connected to the configured `postgres` database via PostgreSQL and Prisma. The server has PostGIS and `btree_gist`; a one-degree latitude geography distance was 110574.3885578 metres, with 112 km inside and 110 km outside `ST_DWithin`. Four migrations were recorded as applied. The applied `20261127151255_init` migration removed the three geography GiST indexes, and the live catalog confirmed they are absent. Added explicit Prisma GiST indexes and reviewed `20261127160000_restore_spatial_indexes` to restore them. That corrective migration is **pending** and has not been applied to the application schema; `npx prisma migrate status` exits 1 for the pending migration. The target's development-only identity has not been confirmed for that write.

Corrected Prisma's PostgreSQL search path to include the server's `extensions` schema, which contains the PostGIS functions. `npm run db:check` now passes. Prepared `scripts/verify-phase3-integration.ts` to create a random isolated schema, apply the complete migration chain there, run data integrity, real concurrent assignment, rollback, geographic query and double-seed checks, then remove only its own schema. It is **not run**: creation/removal of a test schema on the configured Supabase target awaits explicit target confirmation. No application data was changed by this verification session.

Executed `npm run prisma:validate`, `npm run prisma:generate`, `npm run db:check`, `npx tsx scripts/verify-database-readonly.ts`, `npx tsx scripts/inspect-live-schema.ts`, `npx tsx scripts/verify-credential-exposure.ts`, `npm test`, `npm run lint`, `npm run typecheck` and `npm run build`. All these commands passed; `npm test` passed nine tests with one opt-in database suite skipped. The credential scan found no configured database URL or password in 45 tracked text files. Existing live HTTP health tests passed. The read-only catalog also found no role guard triggers or policies; the current database FKs cannot ensure that a referenced profile has the `ORPHANAGE` or `VOLUNTEER` role. Enforcing that cross-table invariant would change the database contract and needs architectural approval.

| Final verification item | Result | Evidence or remaining check |
|---|---|---|
| 1. PostgreSQL connection | PASS | Live `pg` and Prisma queries succeeded. |
| 2. Prisma schema validation | PASS | `npm run prisma:validate`. |
| 3. Prisma Client generation | PASS | `npm run prisma:generate`. |
| 4. All approved migrations applied | FAIL | Four applied; spatial-index corrective migration pending. |
| 5. PostGIS available | PASS | Live extension catalog and function calls. |
| 6. Geographic distance | PASS | Live geography metre and `ST_DWithin` boundary queries; seeded nearby matching remains untested. |
| 7. Foreign key rejection | NOT RUN | Isolated write fixture awaits target confirmation. |
| 8. Duplicate email rejection | NOT RUN | Isolated write fixture awaits target confirmation. |
| 9. Invalid role relationships prevented | FAIL | No database role guard; invalid insert itself not run. |
| 10. Concurrent delivery assignment | NOT RUN | Actual two-connection race awaits isolated test schema. |
| 11. Concurrent device assignment | NOT RUN | Actual two-connection race awaits isolated test schema. |
| 12. Duplicate telemetry rejection | NOT RUN | Isolated write fixture awaits target confirmation. |
| 13. Transaction rollback | NOT RUN | Isolated write fixture awaits target confirmation. |
| 14. Seed idempotence | NOT RUN | Two-run isolated seed test awaits target confirmation. |
| 15. Backend health endpoint | PASS | Live HTTP test in `npm test`. |
| 16. Credentials not exposed | PASS | Tracked-text credential scan; runtime diagnostics redact errors. |
| 17. Lint and TypeScript checks | PASS | `npm run lint`, `npm run typecheck`. |
| 18. Production build | PASS | `npm run build`. |

Remaining: confirm the configured development target and authorization for the isolated schema, run its prepared integration suite, review the resulting real concurrency evidence, and apply the pending corrective migration only to the confirmed FoodGuard development database. The role constraint needs an explicit architecture decision. No database reset or unrelated-record deletion was performed.
