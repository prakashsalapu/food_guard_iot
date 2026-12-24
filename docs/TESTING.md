# Verification plan

Use synthetic adult accounts, two donors, two orphanages, two competing volunteers, one admin, two device IDs and a frozen UTC clock. Run integration tests against migrated PostgreSQL/PostGIS and a TLS broker with per-device ACL. Stub only outbound email, FCM and image provider in CI; exercise each provider against staging before demonstration. Record build, migration, fixture seed, rule version, environment and evidence per run.

| Gate | Exercise | Pass condition |
|---|---|---|
| AT-01 · FR-01–06 | Register each public role; attempt ADMIN registration; verify, approve, suspend, sign out, reset, rotate tokens. Try another owner’s HTTP URL, socket join and guessed photo ID. Release volunteer while connected. | Self-registration cannot grant admin; pending/suspended receive 403 operationally; unauthorized joins fail; protected updates stop immediately. Admin receipt fails. Old refresh reuse revokes family. |
| AT-02 · FR-07–10 | Test expired form, reversed times, fractional servings, unknown allergens, exact radius boundary and just outside. Race 20 requests, two claims, one volunteer claiming two jobs, two different lots competing for final capacity. Cancel/reserve again. | One winner per lot/job, one active job per volunteer, capacity bounded, no orphan events. Losers 409 or ineligible. Old attempt preserved; eligible lot rematches. |
| AT-03 · FR-11–16 | Missing pair/checklist; successful pickup; denied/withdrawn GPS; bad/expired/reused OTP; concurrent receipt and rejection; cancel before pickup; crossing use-by at receipt before sweep. | No unmonitored pickup. Successful receipt only for inspected full lot. Exactly one terminal disposition. Invalid attempts persist, no GPS after closure. Reports reconcile per unit. Notification survives push failure. |
| AT-04 · FR-17–20 | Publish 100 distinct complete records on assigned simulated device; stream while a second unrelated user watches. | 100 unique rows, correct UTC history and units, only assigned parties/admin receive data. Simulation label visible. |
| AT-05 · FR-19,23–25 | Duplicate, same key/different data, invalid JSON/range, retained, null, old boot, wrong delivery, oversized message, disconnect and buffered replay after device reassignment. Advance clock through 45 s. | No duplicate side effects; malformed discarded; null stored DEGRADED; stale/hold by next sweep; old samples stay with original assignment and never refresh live view. |
| AT-06 · FR-21–24 | Run DEMO-1 warning and critical scenarios. Acknowledge, restore readings, attempt receipt/resume, resolve with review; test expired hold separately. | Distinct warning and critical records, visible buzzer, no receipt on hold, no automatic clearance, admin-only documented resume while eligible; expired lot cannot resume. |
| AT-07 · NFR-01–10 | Run load, authorization, privacy, accessibility, retention and recovery drills below. | Record measured results, failures and retest. Guide reviews before pilot. |

## Quality gates

- Load: warm up 5 min then measure 15 min at 100 simultaneous authenticated sessions and 20 devices publishing every 15 s. Exercise dashboard, paged history and inbox reads, small writes and socket reconnects. Record workload mix, infrastructure, request counts/errors, p50/p95/p99 and dropped readings. Ordinary reads p95 <500 ms; measure each fresh reading from backend receipt to instrumented dashboard render; target ≤2 s under controlled network. Report breaches and external network delay separately.
- Reliability: kill process after commit before dispatch and after send before marking sent. Inbox entry remains unique; reconnect converges to REST. Restart scheduler with overdue lots. Disable email, broker, FCM and DB separately; no phantom successes or stale-normal displays.
- Security and privacy: verify access policies across every route, room and status, CSRF checks, cookie flags, token expiry, rate limits, secret redaction and prepared query usage. Check coarse discovery responses and logs for exact coordinates. Test file type mismatch, excess size and removal of identifying metadata. Verify no children’s personal information is requested.
- Accessibility: keyboard-only completion of donation, claim, inspection and receipt; focus, labels, error announcements, contrast, 320px reflow, 200% zoom, screen reader and chart table. Search user-facing text for food-safety or certification claims; inspect meaningful context.
- Data lifecycle: seed records on both sides of 30/90/365-day boundaries and active dependencies. Run cleanup twice; verify scoped deletion, preserved current assignments and correct totals. Restore a backup into an empty isolated DB, compare row counts, constraints and sample timelines. Record observed recovery time and last recoverable timestamp for owner approval.

Release evidence consists of test output, role-scoped screenshots with synthetic data, concurrent transaction results, latency distribution and restore log. No tests have been run against an application at this specification stage.

## Phase 6B allocation verification

Phase 6B adds `npm run test:allocation:isolated` in the backend. Set `PHASE6B_TEST_SCHEMA_APPROVED=yes` for the authorized development test target. The runner uses the same isolated migration and cleanup procedure as Phase 6A. It exercises discovery bounds, coarse detail, capacity, expiry, cross-owner access, request and cancellation history, full-lot races, same-key replay and database rollback over real HTTP and PostgreSQL. Run `test:donations:isolated` and `test:auth:isolated` with their existing flags for regressions.

## Phase 6A backend verification

Actual implementation evidence is appended to PROGRESS.md. Run backend `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. Donation unit tests exercise strict schemas, decimal/unit/time rules, coordinates, cursors, ownership and actual image re-encoding/metadata removal.

With explicit authorization for creating/removing only a disposable schema on a confirmed development server, set `PHASE6A_TEST_SCHEMA_APPROVED=yes` and run `npm run test:donations:isolated`. The runner uses real PostgreSQL/PostGIS, applies all existing migrations in a validated random `fg_donations_verify_*` schema, verifies spatial indexes, starts the API on an ephemeral port and cleans up only that schema. It tests creation/persistence, eligibility, cross-donor access, invalid payloads, version races, cursor/filter scope, history/summary, pre-pickup cancellation/resource release, state restrictions, expiry, rollback, image metadata/ownership/cleanup and upload rate limits.

Only the outbound image provider is stubbed for successful-upload tests. Real HTTP requests verify missing Cloudinary credentials return 503; no successful real provider interaction is claimed. Configure backend Cloudinary secrets privately and separately exercise staging authenticated upload/download/delete before demonstration. Details and configuration: [donation implementation](DONATIONS_IMPLEMENTATION.md). This suite does not close allocation, dispatch, IoT, notification delivery or complete AT-01/02/03 gates.

## Phase 6C browser verification

Run the frontend lint, typecheck, test and build scripts. For the browser suite, use the existing backend browser runner with `PHASE4B_TEST_SCHEMA_APPROVED=yes` and `FG_TEST_GREP=Phase 6C`. From `backend`, run `node --import tsx scripts/verify-frontend-auth.ts`. The runner needs PostgreSQL/PostGIS, Edge, free local ports 5084 and 5184, and server-side Cloudinary credentials for the image case.

Playwright signs in separately as an approved donor and orphanage, configures capacity, publishes and edits a lot, reserves it, verifies both dashboards, releases it and submits a stale request after donor withdrawal. The image case verifies a real private upload, authenticated read, detachment and provider deletion. Tiles are blocked in the map interaction tests to exercise the fallback and avoid automated traffic to the public tile service. The harness migrates a fresh random database schema and checks it for residual fixture images during teardown. Results are recorded in PROGRESS.md.

## Autonomous delivery verification

Use the existing isolated development schema runner with IOT_REQUIRED=true and DEVICE_ENVIRONMENT=SIMULATED. Run the deliveries suite with --autonomous for a three-participant HTTP test with no administrator account. It exercises recipient OTP, the persisted evaluated-reading contract, terminal inventory and reserved-capacity release. The separate browser case named Autonomous monitored custody checks the missing-device and missing-telemetry paths. Test readings and captured test email establish application behavior only. Live broker transport is outside these checks.

Run verify-donations-isolated.ts with --benchmark to measure the first authenticated inbox read, then twenty sequential inbox reads paired with donation publications. The runner cleans its generated schema. Compare builds with the same development database, client, network and sample size.

## Final stabilization checks

FG_DASHBOARD_TRACKING_DB_TEST=yes executes the existing read-only PostgreSQL predicate integration. FG_MANUAL_DELIVERY_DB_TEST=yes runs the supervised rollback integration with NODE_ENV=development, IOT_REQUIRED=false and SUPERVISED_DEMO=true. This exercises the explicitly supervised legacy mode and rolls back every fixture. The monitored browser integration runs separately with IOT_REQUIRED=true.

The isolated donation runner now supports --constraints. It migrates its generated schema on the verified development target, then executes postgres.test.ts with TEST_DATABASE_SCHEMA matching that schema. The original explicitly named disposable database mode remains available. All three formerly skipped integrations have been executed successfully.

FG_PROFILE_DB=yes enables query durations without query parameters, transaction acquisition timing, request IDs, pool counts and stack frame locations. The monitored browser runner owns test-only evaluated telemetry and recipient-email capture endpoints. Those endpoints exist only in its fixture server and require the appropriate authenticated participant role.

The monitored three-session browser assertions passed through DELIVERED and refresh recovery with a ten-connection test pool. Test-only GPS timestamps come from the database clock. The fixture server supplies CORS for its authenticated evaluated-reading and captured-mail endpoints. The run subsequently reported a worker shutdown timeout, so the enclosing command exited unsuccessfully. The transient DNS failure during cleanup was recovered and the generated schema was removed. Keep this command-level failure visible until worker shutdown has been diagnosed.

The latest benchmark completed twenty samples without other database test workloads. Its p95 results were 2,383 ms for inbox and 4,399 ms for publication. These exceeded the earlier measurements. Query timings and read-only EXPLAIN ANALYZE evidence in PROGRESS.md document network variability and the spatial index used.


## December 2026 QA defect regression

Use only the verified non-production development project. The isolated runners confirm the database target, generate unique `fg_*_verify_*` schemas, load synthetic fixtures into that schema and verify its removal afterward. Never point these commands at application records or reset a database. Required PostgreSQL extensions must already exist. Supply `FG_TEST_DATABASE_URL` and, if needed, `FG_TEST_DIRECT_URL` as private process environment variables; neither defaults to the application's runtime database. The runners reject other targets before connecting. Supply any provider or fixture credentials explicitly in the process environment, without creating another environment file. Runners generate synthetic JWT secrets, users, cookies and device data. The browser runner uses an in-memory media transport; monitored handover captures test email and uses evaluated telemetry fixtures without enabling MQTT.

Local backend tests need `NODE_ENV=test`, a synthetic `JWT_SECRET` of at least 32 characters, and synthetic loopback `DATABASE_URL`/`DIRECT_URL` values. Set `IOT_REQUIRED=true`; only the explicit supervised child test uses `IOT_REQUIRED=false` with `SUPERVISED_DEMO=true`. These overrides belong to test processes and never change production configuration. Run `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build` in frontend and backend. Windows sandbox execution must permit esbuild, Node test workers and Edge child processes.

Remote commands run from backend with `node --import tsx` followed by the runner below, after setting the explicit private process variables. Opt-in flags authorize only temporary-schema fixtures; keep `DATABASE_POOL_MAX=10` fixed for comparable runs. Do not run these write-capable commands without separate authorization for the isolated development database.

- `scripts/verify-donations-isolated.ts --qa-defects`, with `PHASE6A_TEST_SCHEMA_APPROVED=yes`: concurrent keyed publication/image upload, deliberately destroyed committed HTTP response, mismatched payload, separate publication, 125 equal-timestamp notifications, cursor precision, ownership and read operations.
- `scripts/verify-donations-isolated.ts`, with `PHASE6A_TEST_SCHEMA_APPROVED=yes`: full donation integration.
- `scripts/verify-donations-isolated.ts --allocation-only`, with `PHASE6B_TEST_SCHEMA_APPROVED=yes`: reservation and capacity races.
- `scripts/verify-donations-isolated.ts --deliveries`, with `PHASE7A_TEST_SCHEMA_APPROVED=yes`, `IOT_REQUIRED=true` and `DEVICE_ENVIRONMENT=SIMULATED`: delivery state, pairing, holds, OTP, privacy and replay.
- `scripts/verify-donations-isolated.ts --constraints`, with `PHASE6A_TEST_SCHEMA_APPROVED=yes`: database constraints inside the generated schema.
- `scripts/verify-donations-isolated.ts --manual-browser`, with `PHASE6A_TEST_SCHEMA_APPROVED=yes`: explicitly supervised four-role rollback test; the runner starts its own Vite server on 5190. The test refuses public-schema fixtures. Tiles and routes are controlled fixtures.
- `scripts/verify-frontend-auth.ts`, with `PHASE4B_TEST_SCHEMA_APPROVED=yes` and a chosen `FG_TEST_GREP`: real authenticated browser tests on 5084/5184. `Autonomous monitored custody` uses three participant sessions without an admin session; `Phase 7C` uses four independent role contexts.
- `scripts/verify-auth-isolated.ts`, with `PHASE4_TEST_SCHEMA_APPROVED=yes`: authentication HTTP/database integration; `--google` adds synthetic provider-verification fixtures.

Local browser commands from frontend:

- `npx playwright test --config tests/homepage/playwright.config.ts`
- `npx playwright test --config tests/auth-ui/playwright.config.ts`
- `npx playwright test --config tests/performance/playwright.config.ts`

The public, role-dashboard and profile checks cover 320, 375, 390, 440, 768, 1024 and 1440px. Contrast checks cover visible text on flat CSS backgrounds; image/gradient surfaces still require visual review. Edge fixtures cover long names, 4,750-character descriptions, long storage history, 999,999,999 kg, session restoration and delayed responses. Existing UI cases cover empty, pending, offline and failed requests.

The performance suite serves production bundles, uses five cold contexts per width (390/1440), and records LCP, CLS session windows and event timing. `FG_PERF_BASELINE=yes` selects a temporary committed-source bundle in `.qa-baseline-dist`; remove that directory after comparison. It is an unthrottled local lab test, not field INP or a production network measurement. API benchmarks use 20 sequential inbox/publication pairs; raw profiling separates pool acquisition and transaction duration, while individual driver timings include database network latency. Do not label those driver durations as pure SQL execution or claim improvements from target failures.


Final execution results and remaining failed commands are in QA_DEFECT_REPORT.md and qa-regression-results.json. Auth browser case recovery is tracked separately in qa-auth-retry-results.json and qa-donor-registration-final.log so the original failed enclosing command is retained. The final volunteer task regression covers retained cached data after a denied eligibility refresh. The full workflow remains failed until a later end-to-end run verifies that final fix. qa-cleanup-check.json confirms no attributable schema remained; an unattributed namespace is preserved rather than deleted.
