# FoodGuard architecture

## Runtime and trust boundaries

One Express/TypeScript process on Railway owns REST, Socket.IO, a persistent MQTT subscriber and small PostgreSQL-backed scheduled jobs. All use the same domain services and database. One replica is the initial deployment. React/Vite on Vercel calls the API over HTTPS. Supabase hosts PostgreSQL with PostGIS. Prisma owns ordinary persistence; reviewed parameterized SQL migrations and queries own geographic operations, partial indexes and row locking. The browser never connects directly to the database or broker.

| Module | Owns | Calls or publishes |
|---|---|---|
| Identity | Verification, sessions, approval, profile and access policies | Verified email adapter, audit |
| Donations | Listing, validation, capacity and spatial discovery | Matching notifications |
| Dispatch | Reservation, claim, custody, location, pairing, inspection, receipt | Telemetry health, audit, disposition, notifications |
| Monitoring | MQTT validation, historical series, versioned evaluation, stale sweep | Dispatch hold command, alerts |
| Communications | Durable inbox, Socket.IO fan-out, FCM registration, transactional outbox | FCM and email adapters |
| Reporting and administration | Scoped totals, incidents, device registration, retention jobs | Public module services and scoped read models |

Suggested repository layout: apps/web, apps/api, apps/simulator, packages/contracts and docs. API feature folders contain routes, Zod schemas, services and persistence. The simulator is a development client with its own credentials. Share wire types and fixtures only. Keep authorization and risk evaluation server-side.

## Transaction and delivery guarantees

HTTP handler authenticates, loads current approval and ownership, validates the command, then a service locks donation, delivery and dependent resources in consistent order. Recheck time and eligibility under lock. Commit state, audit, inbox and outbox together. A unique constraint resolves competing inserts. Retry transient serialization/deadlock failures with a bounded retry; return a retryable service error on exhaustion. After commit a polling dispatcher claims due rows using SKIP LOCKED and leases. Back off with jitter on failures. Persist attempt count, next attempt and last redacted error. Stop after ten failures for operator review. A crash after send can duplicate a signal; event IDs support deduplication. REST and inbox remain authoritative.

Resolve current recipients immediately before external delivery. FCM contains only a generic message and opaque inbox ID. Remove invalid registrations. Use authenticated Cloudinary assets, server-mediated uploads with size/type inspection and metadata stripping; return short-lived access only after donation visibility checks. Process photos before publishing their references. Clean up unclaimed uploads. Email is a replaceable adapter needed for verification, reset and receipt challenges. Failure to send a receipt code leaves delivery open for resend.

## Operations

Separate local, staging/demo and future live databases, credentials, broker namespaces via separate brokers, origins and push projects. Local stack may use PostGIS and Mosquitto with a test mail sink. Build static assets on Vercel; keep Railway always running for MQTT and sweeps. Run migrations once per release with a privileged migration identity; use a least-privilege runtime identity. Put secrets in service environments. Frontend receives public origin and public push configuration only.

Health endpoints separate process liveness from DB readiness. Report broker disconnect and outbox lag as degraded. Monitor read latency, insertion-to-display time, stale assignments, rejected payload counts, queue age and failed deliveries. Log request/event IDs and reason codes; exclude coordinates, contact details, credentials and payload bodies. On broker outage reconnect with capped exponential backoff, preserve deadlines and mark dashboards degraded. On database outage fail writes closed and withhold ingestion acknowledgement where supported; simulator replay supplies recovery. Test backup restore in isolated staging, run integrity checks, then record recovery time and recovered point. Roll back application only to schema-compatible releases; prefer forward migration for data changes.
