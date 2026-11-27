# Phase 3 database implementation

Implemented against [DATABASE.md](./DATABASE.md), [SRS.md](./SRS.md), [API.md](./API.md) and [IOT_PROTOCOL.md](./IOT_PROTOCOL.md). M1.2 remains pending live migration and competing-insert evidence. Authentication, operational services, MQTT ingestion, retention jobs and dashboards are outside this increment.

## Toolchain and connections

Prisma/client/adapter-pg 7.10.1 and pg 8.23.1 support the installed Node 22.17 and TypeScript 5.9. Prisma requires Node 22.12+ or 24+ and TypeScript 5.4+; the backend engine range now permits compatible Node 22 and 24. The registry's Prisma latest tag resolved to an 8.0 release candidate, so stable 7.10.1 was explicitly selected. A scoped override pins Prisma config's Effect dependency to compatible 3.22.5 to resolve GHSA-7589-6fvf-x4pw; installation audit then reported zero vulnerabilities.

[prisma.config.ts](../backend/prisma.config.ts) supplies URLs as required by Prisma 7. The generated TypeScript client is ignored and regenerated before type checking/building. Run `npm run prisma:generate` after `npm ci` before development or tests. Build before installing only production dependencies.

Set secret URLs in the backend's ignored local environment or a secret manager:

- `DATABASE_URL`: least-privilege runtime connection.
- `DIRECT_URL`: direct migration connection, preferred by Prisma CLI over the runtime URL. Use a separate privileged migration identity.
- `SHADOW_DATABASE_URL`: optional dedicated disposable shadow database for `migrate dev`. Validation rejects reused database names, even across host/user aliases; operators must still verify that distinct URLs do not route to the same database.
- `DATABASE_POOL_MAX`: 1–50, default 10; `DATABASE_CONNECT_TIMEOUT_MS`: 100–60000, default 5000.

Sessions use UTC, a 30-second idle timeout and 10-second statement timeout. The reusable lazy Prisma client owns its adapter pool and disconnects after HTTP drains on SIGINT/SIGTERM, with a 15-second shutdown deadline. Database exceptions are not logged. Missing configuration preserves Phase 2 liveness but database operations fail closed. `/api/health` and `/health/live` retain their contracts; `/health/ready` returns minimal database connectivity status, including 503 when unavailable. Future broker/outbox readiness is not implemented.

## Schema and mappings

[schema.prisma](../backend/prisma/schema.prisma) defines 22 models: users, profiles, capacities, sessions, auth_tokens, photos, donations, food_requests, deliveries, iot_devices, device_assignments, sensor_readings, risk_rules, alerts, receipt_challenges, waste_records, location_history, notifications, push_tokens, audit_logs, outbox and idempotency_keys.

Shared profiles hold role-specific information, with orphanage capacities; no separate profile tables were invented. Service point is required when a profile exists. UUIDs use database `gen_random_uuid()`, timestamps use timestamptz(6), quantities numeric(12,3), and sequence bigint. Prisma fields preserve approved SQL snake_case; future DTOs map to API camelCase.

For fields described in prose, concrete names are `adult_contact`, token `expires_at`, `code_digest`, alert `ack_actor_id`/`ack_at` and `resolution_actor_id`/`resolution_at`, `protected_token`, and idempotency `result_reference`/`result_status`. Delivery `rule_id` implements the required pickup pin; outbox `last_error` implements the architecture's redacted-error requirement. Risk-rule version is text for `DEMO-1`. Checklist and rule parameters are JSONB. Packaging, causes, notification kinds and channels remain text rather than invented enums. Notification/outbox events reference audit events. Polymorphic entity/resource/result UUIDs have no single-target FK.

Business history uses RESTRICT; only disposable secrets/session children cascade on user deletion. Explicitly detach alert-reading pointers before purging telemetry. Triggers reject audit/rule updates while permitting approved retention deletion; deployment grants must restrict deletion to the authorized retention/operator identity.

## Migrations and integrity

The [migrations](../backend/prisma/migrations) run in order:

1. `202611270000_extensions`: PostGIS and btree_gist.
2. `202611270001_initial`: generated tables, enums, keys, ordinary indexes and FKs.
3. `202611270002_integrity`: checks, partial unique indexes, spatial indexes, interval exclusion and triggers.
4. `20261127151255_init`: already applied; its generated SQL dropped all three spatial indexes. Preserve this history.
5. `20261127160000_restore_spatial_indexes`: restores those indexes; they are now also represented in the Prisma schema to avoid future drift.

Target PostgreSQL 15+ and PostGIS 3.x. Both extensions require suitable migration permissions or prior operator installation; UUID generation is built into these PostgreSQL versions. The complete chain is also required on a dedicated shadow database. In final verification the configured database had migrations 1–4 applied, while migration 5 was pending and the spatial indexes were absent. No migration was applied by that verification session. Confirm its development-only identity before applying the corrective migration.

Partial uniqueness covers accepted requests, noncancelled deliveries, active volunteer jobs, active device/delivery pairings, unresolved alert causes and active receipt challenges. Expired challenges require explicit invalidation before issuing replacements. The device interval exclusion uses half-open `[start,end)` ranges; adjacent historical assignments are permitted.

Normalized unique email prevents duplicate accounts and rejects mixed-case/padded values. Composite FKs enforce request/donation/recipient consistency, assignment/device consistency, photo ownership and challenge recipient ownership. Telemetry identity is unique on device/boot/sequence.

Checks cover positive finite quantities, whole servings, bounded capacities, valid times, nonempty food metadata, photo type/size, ADC limits, sequence bounds, finite sensors, humidity 0–100, positive pressure, nonnegative resistance/ADC, quality/null consistency and capture tolerance. A row-locking trigger enforces device-specific ADC maxima; lowering a maximum cannot invalidate retained readings. Waste rows require one positive accepted/rejected outcome and rejection details. Location accuracy must be finite and nonnegative. Custom SQL makes allergens nonnullable because Prisma emits nullable SQL arrays.

Future domain transactions still own authorization, role checks, capacity reservation, legal transitions, pickup pairing, captured-time custody, consent, rule/category consistency, and full-lot waste sum/unit reconciliation under delivery lock, as specified. No public write endpoints exist. These service acceptance gates are not claimed by this phase.

## Geography

Prisma uses `Unsupported("geography(Point,4326)")`; writes to required geographic columns must use parameterized SQL. GiST indexes cover service, pickup and location-history points after the pending corrective migration is applied. [geography.ts](../backend/src/database/geography.ts) validates inputs with Zod, binds longitude before latitude, assigns SRID 4326 and casts to geography. `ST_DWithin` uses metres and inclusive radius, default 5000. Matching filters approved/verified users, capacity, availability and active volunteer assignments; results contain IDs and distance rounded to 100 metres, not raw coordinates. Future services must authorize access and recheck under locks. Live PostGIS metre/boundary assertions passed; the full nearby matching query awaits isolated fixture execution.

## Verification and safe application

From the backend directory:

```text
npm ci
npm run prisma:validate
npm run prisma:generate
npm run lint
npm run typecheck
npm test
npm run build
npm run prisma:status
npm run db:check
```

Before applying, confirm the exact FoodGuard development host/database with its owner without sharing credentials. Inspect existing schemas and migration history read-only; collisions require a reviewed baseline, never an automatic reset. Review the pending SQL, then run `npx prisma migrate deploy` only against that confirmed database. Deploy needs no shadow database. Never substitute `migrate reset` or `db push`.

Future `npx prisma migrate dev --create-only` requires an explicitly separate shadow database. Inspect generated SQL and preserve custom safeguards. Initial offline generation used `npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script --output prisma/migrations/202611270001_initial/migration.sql`; this generates ordinary schema only. Do not overwrite applied migration history.

Optional integration test: separately provision/migrate a disposable database named `foodguard_*test`, then set `TEST_DATABASE_URL` and exact `TEST_DATABASE_NAME`. `npm test` never migrates/resets; its database fixture transaction rolls back. It checks duplicate accounts/requests/telemetry, composite FKs, active volunteer uniqueness, overlapping intervals, quantities, ADC limits and metre units. It skips without both settings. Fresh database rebuild, real concurrent races, extension permissions and connected-pool shutdown remain pending evidence.

The dedicated Phase 3 runner `scripts/verify-phase3-integration.ts` can use a uniquely named isolated schema on an explicitly confirmed development server. It requires `NODE_ENV=development` and `PHASE3_TEST_SCHEMA_APPROVED=yes`, deploys all checked-in migrations into that schema, tests real concurrent operations using separate database connections, runs the seed twice there and removes only the schema it created. It never migrates or deletes application `public` objects. The operator must confirm the configured target and schema creation/removal before setting the approval variable. If cleanup fails, the runner reports the generated schema name for scoped manual review.

## Development fixture seed

The Prisma 7 seed command is configured in `prisma.config.ts` under `migrations.seed`. After migration status is clean on a **confirmed FoodGuard development database**, set `NODE_ENV=development`, `DEV_SEED_PASSWORD`, `DEV_SEED_DATABASE_HOST` and `DEV_SEED_DATABASE_NAME` privately in the ignored backend environment. The host/name must exactly match `DATABASE_URL`; never put the password in a command, documentation, chat or frontend environment. The seed refuses production labels and mismatched targets. The password must have 12–72 UTF-8 bytes and is hashed with bcrypt cost 12. Then run `npx prisma db seed` from the backend directory (or `npm run prisma:seed`). Neither command applies migrations.

Fixture identities use the reserved `.invalid` domain and are visibly synthetic: `admin.seed@foodguard.example.invalid`, `donor1.seed` through `donor5.seed`, `orphanage1.seed` through `orphanage3.seed`, and `volunteer1.seed` through `volunteer5.seed`, all at `@foodguard.example.invalid`. The administrator is provisioned only by this development seed; there is no registration endpoint. Profiles use fictional Demo Harbor addresses. All devices have `SIMULATED` mode and `SIM-FOODGUARD-DEV-*` codes; risk rules are labelled `DEMO-1` and `demo=true`. Telemetry is synthetic observation, not a food-safety guarantee.

The seed uses deterministic UUIDs, a transaction-scoped advisory lock, an immutable completion marker and read-back counts and timeline/reconciliation queries. An unchanged rerun verifies and reports `already seeded`; it does not overwrite passwords, records or timestamps. It rejects a partial markerless collision. Do not modify seeded records manually and then expect a rerun to repair them. The initial fixture inserts 14 users/profiles, six capacity rows, 10 donations, five requests and five deliveries (including two cancelled attempts), three simulated devices and closed assignments, 100 readings, four demo risk rules, two alerts, five notifications, three reconciled terminal waste rows and seven audit events. The two cancelled attempts are retained because the approved SRS requires a delivery for every accepted request, even after cancellation.
