# Phase 6A donation backend

Implemented scope: FR-02, FR-04 and FR-07 donor management, with the pre-pickup withdrawal rules from the SRS. Phase 4A/4B and Phase 5 prerequisite evidence is recorded in PROGRESS.md; existing authentication, approval and verification checks remain authoritative. This increment does not close M2.1 or AT-02: recipient discovery/reservation, matching/rematching, notification delivery, dispatch, monitoring and scheduled expiry processing belong to subsequent approved work.

## Contract decisions

The approved schema has no draft status. `POST /api/v1/donations` publishes directly as AVAILABLE; no separate publish endpoint is needed. Categories are COOKED, BAKERY, PRODUCE and OTHER. Units are SERVING (whole numbers) and KG, supplied as positive decimal strings with at most nine integer and three fractional digits. No floating-point quantity totals are used.

Use the approved description for food details. The schema has no separate food-name or dietary-flags field. Allergens are required, including explicit `UNKNOWN` when unknown; storage history is required. Packaging is a delivery pickup inspection field, not a donation field. No fields, tables or enums were silently added for these concepts. Adding separate name/dietary/donation-packaging fields needs a separately approved contract change. Optional `photoId` may be null to omit/detach a photo.

All routes below require a bearer session, the DONOR role, APPROVED account and verified email. Services recheck the account and session under transaction locks. Administrators and other roles do not get a donor mutation bypass. Recipient/volunteer discovery and administrator donation read models are deferred; Phase 6A GETs are donor-only.

| Method and path (prefix `/api/v1`) | Behavior |
|---|---|
| POST /donations | Strict creation payload from API.md; 201 `{data:donation}`. |
| GET /donations | Own donations/history across all states; status/category filters, limit/cursor. Lists hide precise pickup details. |
| GET /donations/:id | Own detail; terminal/overdue history hides pickup coordinates/address. |
| PATCH /donations/:id | Own AVAILABLE lot only, `expectedVersion` and at least one editable creation field. Partial validation merges existing values; increment version. |
| POST /donations/:id/cancel | Own AVAILABLE/RESERVED lot before pickup; nonempty `{reason}`. |
| GET /donations/:id/history | Own immutable donation audit events; limit/cursor. Events include ID, before/after states, reason and UTC occurredAt. |
| GET /donations/summary | Own posted quantity/lots grouped by unit and effective status. These are posted totals, not confirmed distribution/waste reports. Empty account returns an empty array. |
| POST /photos | Multipart field `image`, exactly one JPEG/PNG, at most 5 MiB, no other fields; 201 `{data:{id}}`. |
| GET /photos/:id | Backend-mediated image bytes for a photo linked to a donation visible to its donor, an eligible nearby orphanage, or an administrator; `private, no-store`. |
| DELETE /photos/:id | Delete an owned, unlinked upload; 204. A linked historical photo returns 409. |

Summary/history and photo GET/DELETE are explicit additive routes for the user's Phase 6A request, recorded in API.md. Lists/history default to 25, maximum 100, ordered by time and UUID descending. Every page reapplies owner and filters; malformed cursors and unknown query fields return 400. History accepts only limit/cursor. Cursors are opaque position markers, not authorization credentials.

Cursor timestamps retain all six PostgreSQL fractional digits and use parameterized timestamp/UUID tuple comparisons. They never round-trip through JavaScript Date before filtering, preventing gaps for records sharing the same millisecond. Pairing closure also runs inside PostgreSQL to preserve timestamp precision.

Example creation payload:

```json
{
  "category": "COOKED",
  "description": "Vegetable rice — declared by donor",
  "quantity": "12",
  "unit": "SERVING",
  "preparedAt": "2026-11-28T08:00:00+05:30",
  "useBy": "2026-11-28T12:00:00+05:30",
  "allergens": ["UNKNOWN"],
  "storageHistory": "Donor-declared storage history",
  "pickupPoint": {"lat": 12.97, "lng": 77.59},
  "pickupAddress": "Fictional adult pickup contact location"
}
```

Dates above are illustrative: substitute actual preparation and future declared use-by times. These declarations do not certify food as safe for consumption. Preparation must not be in the future; use-by must be later than preparation and the server clock. API timestamps accept explicit RFC 3339 offsets and return UTC `Z`. Database sessions already use UTC/timestamptz.

## Transactions and location

No new migration is needed. Parameterized SQL writes the existing required `geography(Point,4326)` column with longitude before latitude. Prisma persists ordinary fields, decimals and audit history. The existing composite photo FK also enforces donor ownership. Updates project only editable fields, lock the lot, check expectedVersion and prohibit every edit after allocation. Concurrent same-version edits produce one success and one 409.

Withdrawal locks the lot and active attempt, cancels the retained request/delivery, releases reserved capacity in the original unit, closes device pairing under registry locks, invalidates unused receipt challenges, increments versions and persists audit/inbox records in the same transaction. Inconsistent capacity or post-pickup attempts fail with 409 and roll back. No assignment, MQTT or notification-delivery workflow was introduced. Transient serialization/deadlock errors retry at most twice with jitter, then return 503.

Overdue AVAILABLE/RESERVED lots project as EXPIRED on detail, list, filters and summary, even if a scheduler has not run. An update/withdrawal against an overdue lot commits expiry/resource release and returns 409 EXPIRED. It cannot revive the lot by extending use-by. Periodic sweeps and transit holds remain dispatch/monitoring work; this increment does not mutate active transit from a read.

The application database still needs the previously reviewed `20261127160000_restore_spatial_indexes` migration; read-only verification found the spatial indexes absent. It was not applied here. The isolated integration runner applies the complete existing migration chain only to its own schema and verifies all three GiST indexes. Do not create duplicate indexes or reset the database. Follow DATABASE_IMPLEMENTATION.md's target-confirmation requirements before an application migration deployment.

## Image provider

Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` privately in the backend environment. Credentials never enter DTOs or the frontend. Missing configuration returns 503; it does not fabricate a photo ID or a successful upload.

Multer holds one bounded upload in memory after authentication/eligibility and per-account rate limiting. Signature and declared MIME must match JPEG/PNG; Sharp decodes the complete image with a 25-million-pixel limit, rejects corrupt/animated input, re-encodes it and strips metadata including EXIF/GPS. Processed output must also fit 5 MiB. The verified MIME, processed byte size, owner and generated Cloudinary public ID go into the existing photos table. There is no public URL column: the stable authenticated asset URL is derivable from the key. Clients use `/api/v1/photos/:id`; after ownership/link visibility checks the backend fetches through a signed provider download URL expiring in 60 seconds. That URL is never exposed to the browser.

Cloudinary uses server-signed authenticated image uploads with overwrite disabled and a random asset key. The adapter follows [Cloudinary authenticated uploads](https://cloudinary.com/documentation/upload_parameters) and [private download URLs](https://cloudinary.com/documentation/image_upload_api_reference); [Sharp output](https://sharp.pixelplumbing.com/api-output/) removes metadata by default. Provider upload/delete/download operations have bounded timeouts; errors omit provider diagnostics and credentials.

Upload or database persistence failure attempts remote compensation with the deterministic key, including an ambiguous provider timeout. A failed compensation logs `PHOTO_CLEANUP_REQUIRED` and only the nonsecret generated asset key for operator retry. A provider outage can require manual cleanup of such an unpersisted asset; the database cleanup command cannot discover it. Cancelling an upload before linking: `DELETE /photos/:id`. Cancelling a donation retains its linked asset for authorized history rather than breaking shared/historical references.

`npm run photos:cleanup` removes at most 100 unlinked uploads older than 24 hours per run, rechecking under row locks so a concurrent donation cannot link a removed asset. Linked photos are retained. Remote deletion failure retains the DB row for retry. This is an explicit maintenance command; scheduling and retention approval remain operator responsibilities. Do not run against a production target without the appropriate retention authorization.

Write actions allow 100 attempts per donor per 15 minutes; uploads allow 10, photo deletions 30. Limits use the authenticated account ID and return 429 with Retry-After. The initial single-process deployment uses in-memory limiter state; multiple replicas need a shared store.

## Verification

Run backend lint, typecheck, test and build. `tests/donations.test.ts` adds strict payload/unit/time/location, ownership, pagination and actual image decode/metadata checks. `npm run test:donations:isolated` additionally requires `PHASE6A_TEST_SCHEMA_APPROVED=yes`, explicit authorization for the configured development target, and existing PostGIS/btree_gist. It creates a validated random `fg_donations_verify_*` schema, applies the unchanged migration chain, starts the real API on an ephemeral port and removes only its own schema in finally. Application data/migration history is untouched. Do not run alongside the older fixed-port frontend harness.

The integration suite uses real PostgreSQL, Prisma and HTTP. Only the outbound image provider is stubbed, explicitly in test code through service dependency injection. It tests successful image persistence/linking and compensation without claiming a real Cloudinary upload. HTTP checks also cover genuine missing-credentials 503, malformed/extra files, MIME/signature mismatch, count, size and rate limits. Live Cloudinary upload/download/delete remains a configuration-dependent staging check. Actual results and unresolved prerequisites are in PROGRESS.md.
