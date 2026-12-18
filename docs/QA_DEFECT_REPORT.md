# FoodGuard QA defect resolution - 18 December 2026

Status is based on executed evidence. A fixed implementation is not a claim that every requested end-to-end scenario or performance target passed. No deployment or F5 MQTT implementation was performed. Existing production settings, migrations and database models are unchanged.

| ID | Root cause | Files modified | Fix | Executed verification / expected result | Actual result / status |
| --- | --- | --- | --- | --- | --- |
| FG-01 | Creation ignored Idempotency-Key; retries generated another donation and image | backend/src/donations/{controller,service,photos}.ts; frontend/src/food/{api,DonationForm}.tsx/ts; related unit and isolated runner tests | Actor/route/key transaction lock and stored original response; payload conflict; immutable logical publication and upload keys; duplicate-submit guard; upload compensation and eligibility recheck | Concurrent uploads/publications, destroyed committed HTTP response, retry, changed payload, independent key, one audit/outbox/photo/notification | Isolated regression passed; final upload-suspension regression rerun recorded in qa-regression-results.json. PASS for the concurrency cases |
| FG-02 | Existing safety fields were hidden in the form and omitted from details | frontend/src/food/{DonationForm,FoodDisplay,schema,api}; frontend/src/volunteer/api.ts; backend/src/deliveries/{service,repository}.ts; backend/src/donations/schemas.ts | Editable allergens/storage, preserved legacy values, visible declarations, UNKNOWN distinguished from NONE; contradictory NONE rejected | Form preservation and edits; known/unknown/none display; no safety inference from absent values | Unit and seven-width details tests passed. PASS |
| FG-03 | Inbox returned only 50 despite counting all unread | backend/src/notifications/routes.ts; frontend/src/dashboard/Notifications.tsx; Notifications.test.tsx; isolated runner | Cursor pagination with exact microseconds, bounded pages, deduplicated infinite UI, full unread count | 125 equal-timestamp rows, all pages, no duplicates, invalid cursor, wrong-owner read, repeat read and read-all | PostgreSQL regression and UI test passed; final suite rerun evidence recorded separately. PASS |
| FG-04 | Dashboard/profile collectors downloaded complete history, volunteer downloaded it twice; broad refreshes and token dependency caused unnecessary work | backend/src/deliveries/{routes,controller,service}.ts; donation summary; frontend/src/dashboard/{data,CategoryAnalytics,Notifications}; food dashboards; volunteer Board/api; account pages | Role-scoped aggregate queries, bounded previews, category grouping on existing summary, delivery-specific invalidation, latest-token socket auth, avoid redundant token refresh | Aggregate endpoint, populated charts, targeted cache update, real Socket.IO tests, reconnect; API benchmark | Functional checks passed; performance targets unmet. FAIL for requested latency targets |
| FG-05 | Rider inserted permanently pending ARRIVED; summaries omitted heading; ETA could remain past/stale | frontend/src/volunteer/Delivery.tsx; frontend/src/deliveries/{DeliverySummary,Participant,roadRoute}; related tests | Backend stages/labels, no invented arrival, stale ETA expiry, safety-review wording without normal admin approval | Real monitored lifecycle without admin; API pickup/transit/hold/resume/OTP; four-role supervised progress | Monitored browser and full delivery API passed. Supervised browser reached Delivered but command failed on transient ERR_NETWORK_CHANGED final reads. FAIL for that enclosing command |
| FG-06 | Low-contrast secondary colors and insufficient focus/touch affordances | frontend/src/{index.css,auth/auth.css,landing/homepage.css}; browser contrast helper and cases | Targeted text colors, visible focus, mobile control minimums; branding retained | Landing/auth/registration/dashboard/profile flat-surface text contrast and reflow at 320/375/390/440/768/1024/1440; long content/large quantities | Local UI suites passed. Gradient/image surfaces and comprehensive external accessibility audit are not verified. PASS for executed checks |
| FG-07 | Three source files contained invalid UTF-8 bytes; literal question marks used as separators | auth/LocationSelector.tsx, dashboard/Shell.tsx, pwa/PermissionOnboarding.tsx, auth/account-pages.tsx, food/Dashboard.tsx, deliveries/Participant.tsx | UTF-8 normalization and intended punctuation restored | Type/build checks; browser rendering and long-content tests | Passed. PASS |
| FG-08 | Backend fallback port differed from working env examples; dev launcher overrode explicit process env | backend/src/config/env.ts; scripts/dev-server.mjs; README.md | Default 5001, process env precedence, explicit isolated env last; test ports isolated; production URLs retained | Type/build/lint; local Vite/API browser runners | Passed. PASS |
| QA-01 | Raw handshake assertion depended on transport frames; obsolete task link | frontend/tests/browser/workflow.spec.ts | Authenticated Socket.IO connection/event checks and current task URL | Real-time browser runner, authenticated local socket tests | Authenticated connection imports and task selectors corrected; local socket tests passed. Remote reconnect recovery still failed with account-change protection during an in-flight request. FAIL |
| QA-02 | Active fixture mounted HistoryPage, obsolete rider selectors, public map dependency | frontend/tests/manual-delivery-harness.tsx; backend/tests/manual-delivery.postgres.test.ts; isolated runner | ActivePage with delivery ID, accessible progress list, controlled tiles/routes, temporary-schema-only fixture | Four contexts advanced Accepted -> Heading -> Picked Up -> In Transit -> Delivered | ActivePage fixture and all four synchronized stages through Delivered verified. Enclosing supervised command failed on two ERR_NETWORK_CHANGED final reads. FAIL |
| QA-03 | New creation fixtures used legacy categories rejected by creation schema | backend/scripts/{verify-donations-isolated,allocation-checks,verify-frontend-auth}.ts; browser volunteer/cross-role fixtures | Current categories for creation; legacy compatibility unit tests retained | Donation, allocation and delivery integration; legacy edit tests | Current-category allocation and delivery integrations and legacy edit unit tests passed. PASS |
| QA-04 | Synthetic contacts violated Indian mobile validation; labels/selectors stale | backend auth/browser fixture scripts; frontend tests registration/browser/auth-ui | Valid synthetic numbers, current labels, consent payload, current links/cards/progress | Local full UI suite and real auth/browser runners | Auth, form/media, local UI and deterministic task fixtures repaired. Final volunteer browser exposed a stale claim action; fixed and all seven task unit tests passed. Full volunteer browser after that final fix was not rerun. FAIL for strict browser verification |
| QA-05 | Anonymous admin expected generic login | frontend/tests/browser/auth.spec.ts, cross-role.spec.ts | Dedicated /admin/login with Admin email and Sign in to administration; authorization retained | Local admin UI and real cross-role runner | Anonymous admin redirects and real all-role login/logout/authorization browser checks passed. PASS |
| QA-06 | Test settings were implicit; old fixture assumptions mismatched approval/session behavior | docs/TESTING.md; isolated runners; Playwright config | Synthetic secrets, explicit development identity, unique schemas, cleanup assertions, media/telemetry fixtures, finite action timeouts | Units, builds, lint/typechecks, isolated constraints/HTTP/browser runs | Synthetic environment, verified identity, isolated fixtures, cleanup and local build/lint/type gates verified. PASS |

## Actual performance

Same verified development project, 20 sequential samples, pool limit 10, baseline commit 57eec2f and current implementation:

| Metric | Before | After | Target | Result |
| --- | ---: | ---: | ---: | --- |
| Inbox API p95 | 978 ms | 1,395 ms | <500 ms | FAIL |
| Donation publication p95 | 2,295 ms | 4,465 ms | <1,000 ms | FAIL |
| First inbox | 2,677 ms | 3,006 ms | Informational | No improvement established |
| Median backend GET | 860 ms | 1,190 ms | Informational | Includes auth/database waits |
| Median backend POST | 2,012.5 ms | 3,643 ms | Informational | Includes transactional idempotency |
| Median transaction acquisition including BEGIN | 279 ms | 374.5 ms | Informational | Pool waiters observed: 0 |
| Median transaction total | 1,442 ms | 2,891.5 ms | Informational | Driver timings include remote transport |
| Monitored pickup | Not measured comparably | 9,458 ms | <1,000 ms | FAIL |
| Monitored transit browser request | Not measured comparably | 8,797 ms | <1,000 ms | FAIL |
| Transit socket after HTTP acknowledgement | Not measured comparably | 668 ms | <1,000 ms | PASS for this sample |

Read-only database timing: cold connection 1,842.3 ms; five warm clock-query round trips 295.5-309.2 ms, server SQL execution 0.020-0.028 ms. The remainder includes transport, driver and unmeasured server overhead. It cannot establish the SQL time of inbox/publication queries. Raw request/query/transaction evidence is in qa-benchmark-before.log, qa-benchmark-after.log, qa-performance-summary.json and qa-database-timing.json. External uploads/email/routing were excluded from this API benchmark, so their production latency is unmeasured.

Production-bundle homepage, local unthrottled headless Edge, five cold contexts per width:

| Width | Maximum LCP before/after | Maximum CLS before/after | Maximum scripted interaction duration before/after |
| --- | --- | --- | --- |
| 390 | 368 / 376 ms | 0.000187 / 0.000187 | 16 / 24 ms |
| 1440 | 228 / 232 ms | 0.000653 / 0.000653 | 24 / 24 ms |

These lab samples meet LCP/CLS and scripted interaction targets. Field INP, throttled mobile performance, authenticated production LCP and external-provider delay remain SKIPPED. No performance improvement is claimed.

## Evidence and remaining work

Final command exit codes are in qa-regression-results.json; each qa-*.log records actual assertions and cleanup. A zero code means the command passed, not that every possible scenario was covered. Earlier failed attempts remain described here where they explain unresolved risk. The full local suites, monitored browser and delivery API runs are separate evidence from remaining failed legacy regression commands.

Remaining defects: API latency targets; any nonzero regression result after the final retry; comprehensive image/gradient contrast review; production-provider timing and field INP. F5 MQTT is deferred by instruction. No deployment occurred.


## Final local gates

Node 22.17.0, npm 10.9.2. Backend unit run: 66 passed, zero failed, three opt-in integrations verified separately. Frontend final run: 160 passed, zero failed. Both production builds, both lint commands and both type checks passed. The earlier 125-row UI timeout was reproduced only while builds competed for CPU; the case completed in 2.1 seconds alone and the full 160-test run passed after assigning a 15-second case budget. No assertion was disabled.

The broader remote donation retry was interrupted by ECONNRESET/P1017 after image, ownership, paging, cancellation and resource checks. Its temporary schema was identified through the namespace catalog, synthetic fixture contents and absence of active use, removed, and verified absent. The interrupted volunteer runner schema was handled the same way. Cleanup evidence: qa-interrupted-cleanup.json. A separate unattributed temporary schema is preserved and will be listed by the final cleanup check.


Authentication retry evidence: real login/logout, restored sessions and cross-role denial passed for all four roles. Profile/password change, CSRF and concurrent refresh recovery, multi-tab logout, suspension, admin account listing and separate capacity units passed in isolated browser groups. The donor registration reload case passed on its final retry with the same 25-second assertion budget used by the other remote suites; orphanage and volunteer registration had already passed. Earlier command failures remain in their logs. No authentication or authorization check was relaxed.


Final authentication case coverage is PASS after retries: donor/orphanage/volunteer registration and reload restoration; all-role login/restoration/authorization/logout; invalid credentials and anonymous admin redirect; profile/password/capacity edits; CSRF; multi-tab logout; suspension; and admin listing. `auth-browser-regression` retains the original failed enclosing command code, while `auth-browser-final-coverage` records the case-level recovery after `qa-auth-retry-results.json` and the final donor case. This distinction preserves the failed run history.


## Final regression outcome

| Check | Final outcome |
| --- | --- |
| Frontend full unit suite | PASS: 160/160 before the final task fix; final affected task suite PASS: 7/7, including the added stale-cache/access-denial case |
| Backend full unit suite | PASS: 66, zero failures; three opt-in integrations handled separately |
| Frontend/backend lint, type checks and production builds | PASS after final changes |
| Public browser suite | PASS: 10 |
| Authenticated local UI suite | PASS: 32 |
| Long descriptions, usernames, storage history and large quantities | PASS: additional seven-width browser case |
| Isolated allocation races, constraints, tracking predicate | PASS |
| Isolated auth and synthetic Google provider integration | PASS |
| Auth browser case coverage after retries | PASS, including final donor registration/restoration |
| Donation form, reservation/cancellation and private media browser workflow | PASS: 2 |
| Full isolated delivery API regression | PASS: all eight groups |
| Monitored browser delivery without administrator session | PASS: 1, with verified cleanup |
| Donation general integration | FAIL: ECONNRESET/P1017 interrupted expiry checks; suspension-during-upload and image compensation checks had passed before interruption |
| Real-time reconnect browser | FAIL: account changed during an in-flight request; protection retained |
| Four-role browser | FAIL: recipient rejection succeeded, donor reload displayed Service is unavailable |
| Supervised four-role rollback browser | FAIL: every progress stage reached Delivered, then two Edge ERR_NETWORK_CHANGED reads failed the command |
| Volunteer workflow browser | FAIL in its last full run: stale cached claim action remained after access denial. Final code fix has PASS unit evidence, not a new full browser pass |
| API p95 and ordinary mutation targets | FAIL with actual measurements above |
| Field INP, provider timing, image/gradient contrast audit | SKIPPED; local lab/flat-surface checks are documented separately |

The final task fix suppresses Review and claim when a selected-task eligibility refresh errors, even when React Query retains earlier claimable data. Its regression first loads a claimable task, then returns 403 for the same cached ID and verifies that the claim action disappears without issuing a command. No server authorization or safety condition changed.

The observed 668 ms socket delay is measured after HTTP acknowledgement; it does not independently establish commit-to-render latency. The complete real-time performance target remains unverified because the reconnect regression failed.

Final read-only cleanup verification checked 44 schema names present in the saved logs: **zero schemas attributable to this task remain**. The only matching namespace left was `fg_frontend_verify_c39bc24b4f28`. It is unattributed and was preserved. See `qa-cleanup-check.json` and `qa-interrupted-cleanup.json`. No existing application records, public schemas or production database were modified. No deployment was performed.
