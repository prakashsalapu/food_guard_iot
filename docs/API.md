# HTTP and real-time contracts

All paths below use /api/v1 except /health/live and /health/ready. JSON, camelCase, UUID IDs, RFC 3339 timestamps with offsets, decimal quantity strings and WGS84 points {lat,lng}. Reject unknown input fields, nonfinite numbers, invalid bounds and unsupported units. Responses use {data:object} or {data:array,nextCursor:string|null}; DELETE or empty actions may return 204. Lists default 25, maximum 100; opaque cursor encodes last sort time and ID, newest first. Filters and owner scope apply to every page. Clients must fetch authoritative state after a 409.

Legacy `/api/auth/*` requests receive a 307 redirect to `/api/v1/auth/*`, preserving the HTTP method and request body. New clients should use `/api/v1/auth/*` directly.

Authentication uses bearer access JWT (15 min proposed) and rotating 7-day refresh cookie, Secure, HttpOnly. Deploy same-site custom origins by preference; for cross-site cookies require SameSite=None; Secure and test browser restrictions. Cookie-bearing commands require approved Origin and session-bound CSRF token via X-CSRF-Token (provided at login/refresh; session bootstrap via GET /auth/csrf with credentialed allowlisted origin). Pin signing algorithm, issuer and audience. Check active session, suspension and role on operational calls and socket joins; new APPROVED public participants may operate before email verification; legacy PENDING participants still require verified email. Public participants do not require account review. Hash passwords with bcrypt, reject inputs exceeding 72 UTF-8 bytes, minimum 8 characters. Verify and reset tokens are random, expiring and single-use. Rate-limit auth and email challenges by account and source. Allowlist origins explicitly.

| Routes | Caller, input → successful result |
|---|---|
| POST /auth/google/start, /auth/google/credential | Start a browser-bound challenge, then exchange a verified Google credential for a FoodGuard session or an explicit link/onboard step. |
| GET /auth/google/context | Restore the verified continuation for this browser and flow ID. |
| POST /auth/google/register, /auth/google/link | Complete the public profile or confirm the existing FoodGuard password and issue a session. Exact inputs, cookies, headers and responses are in [Google authentication](GOOGLE_AUTH.md). |
| POST /me/change-password for a Google-only account | Returns 409 PASSWORD_UNAVAILABLE when the signed-in user has no existing FoodGuard password. |
| POST /auth/register | Public {email,password,role,displayName,adultContact,servicePoint:{lat,lng}}; public roles only → 201 session for a new account, 202 generic notice for an existing email. Phone number and service point are required to create the profile atomically. |
| POST /auth/verify-email, /auth/forgot-password, /auth/reset-password | Public {token}, {email}, {token,newPassword}; respectively verify (204), generic 202, reset and revoke sessions (204). |
| POST /auth/login, /auth/refresh, /auth/logout | {email,password}, cookie, cookie; login/refresh → {accessToken,csrfToken,user:{id,role,approval,verified}} and cookie; logout revokes session and clears cookie. |
| GET /auth/csrf | Credentialed allowed origin and active refresh cookie → {csrfToken}. |
| GET /me, POST /me/change-password | Self → current user summary; {currentPassword,newPassword} → 204 and revoke all sessions. |
| GET /me/sessions, DELETE /me/sessions/:id | Self → active session IDs and expiry; revoke an owned session → 204. |
| GET/PATCH /me/profile | Self; patch adult contact, displayName, address, servicePoint; orphanage capacities [{unit,maximum}], volunteer available. Cannot reduce capacity below reserved. Returns own profile. |
| POST /photos | Approved donor, multipart image (JPEG/PNG, ≤5 MiB) → 201 {id}; invalid media 415, oversize 413. |
| GET/DELETE /photos/:id | Approved donor: GET streams a photo linked to own donation; DELETE removes an own unlinked upload (204), linked assets return 409. No public image URLs. |
| POST /donations | Donor {category,description,quantity,unit,preparedAt,useBy,allergens,storageHistory,pickupPoint,pickupAddress,photoId?} → 201 donation. Require preparedAt ≤ now < useBy, nonempty description/history/allergens. |
| GET /donations, GET/PATCH /donations/:id | Role-scoped discovery/history; filters status,category. PATCH donor own AVAILABLE lot with expectedVersion and editable creation fields; increment version and rematch. |
| POST /donations/:id/requests | Eligible orphanage {} → 201 {requestId,deliveryId,status:"ACCEPTED"}. Atomically check current availability, distance and capacity. No separate accept needed. |
| POST /requests/:id/accept | Compatibility command, owning recipient only. Existing accepted request returns its reservation (200); cancelled request returns 409. Cannot create or transfer reservation. |
| POST /donations/:id/cancel | Owning donor {reason} → updated donation. |
| GET /donations/:id/history | Owning approved donor; limit/cursor → immutable donation audit events, newest first. |
| GET /donations/summary | Approved donor → [{unit,status,lots,quantity}] scoped to own posted lots; distinct units, effective expiry; not confirmed distribution/waste totals. |
| GET /deliveries, GET /deliveries/:id | Admin or related participant; eligible volunteers also see redacted AWAITING_CLAIM summaries; list filters status. Detail includes state, version, risk, monitoring timestamps and permitted actions. |
| POST /deliveries/:id/claim, /release, /cancel | Eligible volunteer {}, assigned volunteer/admin {reason}, assigned recipient/admin {reason}, respectively. Apply SRS transitions → updated delivery. |
| POST /deliveries/:id/device-assignment | Assigned volunteer while ASSIGNED {code} → 201 {assignmentId,deviceId}; enabled, same environment, unpaired. |
| POST /deliveries/:id/pickup | Assigned volunteer {checklist:{identityChecked:true,packagingInspected:true},packagingCondition:"INTACT"}; fail closed on missing inspection or device → updated IN_TRANSIT delivery. Damaged package: record concern via pre-pickup cancellation/escalation to admin. |
| POST /deliveries/:id/location | Assigned volunteer in transit/hold {consent:true,lat,lng,accuracyM,capturedAt}; lat ±90, lng ±180; reject future or pre-pickup timestamps; 201 {id,capturedAt}. GET same path returns latest authorized point or null. |
| POST /deliveries/:id/hold, /resume | Assigned participant or admin {reason} to hold; admin only {inspection,disposition} to resume; reject active blocking causes → updated delivery. |
| POST /deliveries/:id/receipt-code | Assigned recipient in transit {} → 202; email 6-digit code to verified account only. Resend ≥60 s apart, invalidate prior code. |
| POST /deliveries/:id/receipt | Assigned recipient {otp,inspection,quantity,unit}; verify in transaction, consume code, record outcome → updated delivery. Commit failed attempt counters even when returning error; lock out after five. |
| POST /deliveries/:id/reject | Assigned recipient in transit/hold or admin on HOLD {inspection,reason,quantity,unit,disposalOutcome}; full lot only → updated delivery. |
| GET /deliveries/:id/readings, /alerts | Related donor, assigned recipient/volunteer or admin. Readings accept from inclusive, to exclusive, cursor; return capture and receipt times, quality, sensor fields and mode. Alerts include cause, severity, status, rule version. |
| POST /alerts/:id/acknowledge, /resolve | Assigned parties/admin may acknowledge {}; admin resolves {inspection,disposition}. Return alert. Resolution alone does not resume delivery. |
| GET /notifications, PATCH /notifications/:id | Owner only; {read:true} → notification. POST/DELETE /me/push-tokens register {token} / revoke {tokenId} for caller. |
| GET /reports | Approved roles, from/to UTC and optional unit. Scope by own donated/received/delivered lots or all for admin. Return [{unit,distributed,rejected,completedLots,rejectedLots}] from terminal dispositions by completedAt. |
| GET /admin/users, PATCH /admin/users/:id | Admin; patch {approval: APPROVED or SUSPENDED,reason} to reactivate or suspend an account. Audit changes and revoke target sessions. |
| GET/POST /admin/devices, PATCH /admin/devices/:id | Admin; create {code,mode,credentialRef,adcMax}, patch {enabled,reason}. Return metadata excluding credentials; disable during transit raises hold. |
| GET /health/live, /health/ready | Minimal public status, 200 or 503; no secrets or provider details. |

## Response policy

Donation DTO includes id, category, quantities, declared times, allergens, storage history, status and version. Before assignment expose only approximate distance, never raw points, address, contact, or GPS. Eligible orphanages may see food details; eligible volunteers see coarse pickup/job summary. Donor sees own details; assigned recipient and assigned volunteer get necessary pickup/drop-off details. Admin reads operational data. Former volunteers lose access on release. Terminal history hides precise location by default. No public operational reads.

Require Idempotency-Key on reservation, claim, pickup, receipt and reject. Replay same actor/route/key and body returns original successful result subject to current access; conflicting body returns 409. Code failures count even on retry; clients never auto-retry invalid codes. Conditional edits carry expectedVersion; mismatch → 409 VERSION_CONFLICT.

Error shape: {"code":"STATE_CONFLICT","message":"Delivery is on hold.","requestId":"opaque-id"}. 400 VALIDATION_ERROR or INVALID_OTP, 401 UNAUTHENTICATED, 403 FORBIDDEN for known inaccessible objects, 404 NOT_FOUND for missing IDs, 409 STATE_CONFLICT/EXPIRED/CAPACITY_CONFLICT, 429 RATE_LIMITED plus Retry-After, 503 TEMPORARILY_UNAVAILABLE. No stack traces, credentials or sensitive fields.

Zod validation failures include `details:[{field,message}]` in the 400 response. `field` uses camelCase request paths such as `servicePoint.lat`; unknown fields are identified without echoing their values. Passwords and submitted values are never returned. Registration requires `email` (valid email, at most 320 characters; normalized to lowercase), `password` (at least 8 characters and at most 72 UTF-8 bytes), `role` (DONOR, ORPHANAGE or VOLUNTEER), `displayName` (nonempty, at most 160 characters) and `adultContact` (7 to 15 digits, labelled Phone Number in the UI), and `servicePoint` with finite numeric `lat` in [-90,90] and `lng` in [-180,180]. Unknown fields are rejected. Orphanage capacities and volunteer availability are managed later through `PATCH /me/profile`.

## Socket.IO

Handshake auth {accessToken}; verify eligibility and expiry; disconnect on expiry/revocation. Server joins user:{userId} itself. Client sends join-delivery {deliveryId}; successful ack {ok:true}, failure {ok:false,status:403,code:"FORBIDDEN"}. Recheck at emission or evict on assignment change before broadcasting. Envelope {eventId,occurredAt,deliveryId?,data}; sensor-reading carries latest reading ID and measurement DTO, device-status carries connectivity/quality, alert-created carries alert ID/severity, delivery-updated carries status/version, location-updated carries permitted current point. notification-created uses the owner's room and inbox ID. Use participant-specific projections when fields differ. Clients deduplicate eventId and refetch detail, alerts, inbox and latest readings on reconnect.

Before application coding publish the machine-readable OpenAPI contract derived from this catalog with examples, schemas, errors and authorization tests. This document is the human-review contract.

## Phase 6B orphanage and donor endpoints

All routes use the `/api/v1` prefix and an active session for a verified, active participant account. Donors keep the Phase 6A view of their own donations. Available discovery and assigned recipient detail use the same donation paths for orphanages.

| Method and path | Caller and behavior |
|---|---|
| GET /donations | Orphanage sees available, unexpired full lots within its service radius that fit remaining capacity in the original unit. Filters are `status=AVAILABLE`, `category`, `unit`, `minQuantity`, `maxQuantity`, `useByAfter`, `radiusM`, paired `lat`/`lng`, `limit` and `cursor`. |
| GET /donations/:id | Orphanage receives coarse eligible details before reservation. The assigned orphanage can see the pickup point and address during an active reservation or delivery. |
| POST /donations/:id/requests | Orphanage submits `{}` and an `Idempotency-Key` of 1–128 letters, digits, dots, underscores, colons or hyphens. Returns 201 with request ID, delivery ID and ACCEPTED. |
| GET /requests | Orphanage sees its requests. Donor sees requests against its lots. Filters are `status`, `allocated=true` for active allocations, `limit` and `cursor`. Quantity, unit and donation status describe the current lot. |
| GET /requests/:id | Owning orphanage or owning donor can retrieve the request, current lot quantity/unit and linked delivery status. |
| GET /donations/:id/requests | Donor reads request history for one owned lot, with the same paging and filters. |
| POST /requests/:id/accept | Owning orphanage submits `{}` to retrieve an already accepted reservation. Returns 409 for a cancelled request. |
| POST /deliveries/:id/cancel | Assigned orphanage or operational admin submits `{reason}`. Before pickup this releases the full capacity, preserves the attempt and returns the updated delivery summary. |

The SRS grants acceptance to the first eligible request. A donor can withdraw their own lot through the existing donation cancellation command. The request status vocabulary is ACCEPTED/CANCELLED. Rejection at receipt is a later custody operation. The three request history/detail GET paths above specify the reads requested in Phase 6B.

The registered service point defines geographic eligibility. Optional lat/lng confirm that point within one metre. A different query origin yields an empty page. `MATCH_RADIUS_M` defaults to 5000 metres and `radiusM` can narrow it. PostGIS evaluates inclusive distance on WGS84 geography and returns distance rounded to 100 metres. Results sort by reported distance, then UUID. Request history sorts newest first with microsecond timestamp/UUID cursors. Both lists default to 25 and cap at 100.

Reservation retries within 24 hours return the original successful response for the same actor, donation route, key and body, including after a later cancellation. Fetch the request to see its current state. A conflicting payload under a retained key returns 409. A different key must satisfy all current allocation conditions.

## Phase 7A delivery endpoints

All paths below are relative to `/api/v1`. Operational requests require a verified, active participant account and a current bearer session. The volunteer's saved service point controls discovery independently of consented GPS during custody.

| Method and path | Behavior |
|---|---|
| PATCH /volunteers/me/availability | Volunteer submits `{available,servicePoint?}` and receives the saved availability and point. GET /me/profile also returns the profile. |
| GET /deliveries | Accepts status, view, radiusM, limit and cursor. Views are `nearby`, `active` and `history`. Nearby is volunteer-only and reports distance rounded to 100 m within MATCH_RADIUS_M. Active and terminal history are scoped to the participant, with global access for admins. Pages sort by reservation time and delivery ID, newest first. |
| GET /deliveries/:id | Eligible volunteers see a coarse job before claim. Participants see custody, permitted lifecycle commands, monitoring and pairing metadata. Assigned parties can retrieve the addresses needed for handover. Terminal detail hides precise addresses and GPS. |
| POST /deliveries/:id/claim, /release, /cancel | Claim uses the existing Phase 6B delivery ID. Release returns the same reservation to the job board and ends its pairing. Cancellation uses the Phase 6B command and releases the full capacity. |
| GET, POST /admin/devices and PATCH /admin/devices/:id | List metadata, register an environment-matched device, or set enabled with a reason. Supply a secret-manager reference in credentialRef. Responses omit the reference. Disabling a paired device during transit places its delivery on hold. |
| GET /admin/devices/:id/assignments | Admin pages through device intervals, newest start first. A null endAt identifies an open interval. The registry list itself pages by UUID. |
| POST, DELETE /deliveries/:id/device-assignment | The assigned volunteer submits `{code}` to pair an enabled device before pickup. The assigned volunteer or admin can release it before pickup with DELETE. |
| POST /deliveries/:id/pickup, /hold, /resume | Pickup requires the documented checklist, INTACT packaging, an active device and a category rule. Participants may report a hold. Admin resume requires inspection, disposition, current monitoring and resolution of blocking causes. |
| GET /deliveries/:id/alerts and POST /alerts/:id/resolve | Participants and admins can page through causes, severities, statuses and rule versions. Admin records inspection and disposition for an addressed cause. Resumption requires a separate command. |
| POST, GET /deliveries/:id/location and GET /deliveries/:id/location/history | During transit or hold, the assigned volunteer posts a consented point. Participants and admins read the latest point or page through history. Points carry capturedAt, accuracyM and stale. Latest returns null before the first update. |
| POST /deliveries/:id/receipt-code, /receipt, /reject | Assigned recipient requests a code at their verified email. Receipt and rejection require an inspection and the full quantity in the original unit. Rejection also requires reason and disposalOutcome. Admin can reject a delivery on hold. |

Claim, pickup, receipt and rejection require Idempotency-Key and return `{data:{id,status,version}}`. A successful retry within 24 hours returns its original projection after a current-access check. Changed validated input under the same key returns 409. An invalid receipt code returns 400 and consumes an attempt. The fifth failed attempt invalidates the challenge. Requesting another code within 60 seconds returns 429 with Retry-After. Unavailable email transport returns 503.

## Phase 7B volunteer client

The volunteer workspace uses the Phase 7A endpoints above. Discovery shows the category, quantity, declared use-by and approximate pickup distance. The assigned delivery view reads the authorized addresses and adult contacts from delivery detail. Phase 7A omits lot descriptions and organization names from the volunteer projection. Pairing returns a device UUID for the current client session. Delivery detail supplies its code, mode, enabled flag and assignment timestamps.

Location sharing requires an explicit opt-in and runs while the active delivery page is visible. The client submits at most one point every ten seconds using the browser capture timestamp. Navigation away, logout, an ineligible delivery state or loss of access ends the watch. Pickup, destination and volunteer markers show positions. Address details remain available when map tiles fail. Monitoring cards use the assigned mode, latest capture, quality and risk fields returned by delivery detail. Sensor measurements and connectivity remain unavailable pending Phase 8.

## Phase 7C cross-role delivery views

Donor and orphanage delivery lists use the existing participant-scoped active and history views. Received donations use the orphanage history view with `status=DELIVERED`. Related delivery detail includes category and the assigned volunteer's display name during an active assignment for the donor, recipient and admin. The name is omitted from terminal views along with precise location. Terminal detail includes the recorded accepted and rejected quantities, unit, and any rejection reason and disposal outcome. Receipt and rejection retain the original recipient OTP, monitoring and full-lot guards.

The device registry accepts `search` by code substring or complete UUID and optional `mode` and `enabled` filters before pagination. Admin-only `GET /admin/devices/:id` returns the same metadata as the list. List and detail include `activeAssignment`, with assignment ID, delivery ID and start time, or null. Credential references are write-only. Registry enabled state, assignment and connectivity are displayed separately.

Admin can release a device before pickup. `DELETE /deliveries/:id/device-assignment?assignmentId=<uuid>` returns 409 if that assignment has ended or been replaced. The assigned volunteer pairs the device by code through the existing POST command.

## Worked reservation and receipt

An eligible orphanage sends POST /donations/{id}/requests with body {} and a fresh Idempotency-Key. A 201 result includes data.requestId and data.deliveryId. The client opens GET /deliveries/{deliveryId}; a volunteer can now claim that job. A different recipient racing the same lot receives 409 and refreshes discovery. Releasing the volunteer returns the job to AWAITING_CLAIM without issuing another reservation.

At receipt the assigned orphanage submits {"otp":"064215","inspection":"Packaging inspected on arrival","quantity":"12","unit":"SERVING"} with a new Idempotency-Key. The service locks the delivery, checks the latest complete capture is fresh, checks for unresolved critical causes and verifies the code and deadline. No reading yet, including during startup grace, blocks receipt. A successful result includes status DELIVERED and completedAt. The same transaction writes distributed quantity 12 and rejected quantity 0. Neither an OTP nor an acknowledgement overrides a hold.

## Participant access without account review � 14 December 2026

Donors, volunteers and orphanages can use operational routes without administrator review, including legacy accounts stored as PENDING. Suspended accounts remain restricted; unverified APPROVED public participant accounts may operate while email delivery is unavailable; administrators require separate provisioning and active status.

Login, refresh and `GET /me` retain the stored `approval` value and add `user.operational: boolean`. The client uses this server value for routing; when absent in older test fixtures it allows verified, active public participants and requires approved administrators. Backend middleware, transactional participant checks, discovery and claim queries apply the same rule.

## F3 notification endpoints

Authenticated operational users can GET `/api/v1/notifications` for their latest 50 persisted notifications and unread count, GET `/api/v1/notifications/unread-count`, PATCH `/api/v1/notifications/:id` with `{read:true}`, and POST `/api/v1/notifications/read-all`. Reads and updates are scoped to the bearer user's ID. Socket.IO connects at `/api/socket.io` with `{accessToken}` in the handshake and emits `notification-created` to the authenticated user's room. Delivery outbox events are sent only to current delivery participants after a successful commit; clients refetch the protected REST data on arrival and reconnect.

## Autonomous delivery commands

The assigned volunteer posts to the existing delivery endpoints in order: claim, heading, pickup and transit. Each uses an Idempotency-Key. Heading records a milestone within ASSIGNED. Pickup validates the checklist, packaging, device and applicable rule in monitored mode. Transit accepts a valid PICKED_UP delivery. The recipient requests a receipt code and submits the inspected full-lot quantity, unit and OTP. Completion rechecks telemetry, expiry and unresolved critical alerts. An administrator can investigate a HOLD and submit a documented resolution and resume after all blockers clear.

The donor donation list now includes pickupAddress for the authenticated owner's lots. Nearby discovery retains its existing location redaction. No database migration is required.


## QA corrections: publication, inbox and dashboard contracts

`POST /donations` and `POST /photos` accept `Idempotency-Key` (the existing allocation key format). Keys are scoped to the authenticated actor and route. Matching validated payloads replay the original 201 result; a changed payload returns 409 `IDEMPOTENCY_CONFLICT`. The lock, retained result and database effects share a transaction. Photo retries reuse the provider asset and publication retries do not repeat audits or notifications. The browser keeps its key, payload and uploaded image through an uncertain response. An omitted header retains legacy one-request/one-publication behavior; retrying clients must send a stable key. Separate intentional publications use new keys. No schema change is required.

`GET /notifications?limit=50&cursor=...` returns `{data:{items,unread,nextCursor}}`. Limit is 1-100. Cursors preserve the descending `(created_at,id)` boundary at PostgreSQL microsecond precision. Unread counts cover the whole owned inbox, independent of page size. Existing individual-read and read-all routes retain their authorization and idempotent behavior.

`GET /deliveries/summary` returns authenticated, role-scoped `{data:{active,activeRequests,completed,categories,activity}}`. Categories contain `{category,count}` for completed deliveries; activity contains six UTC calendar months with `{name,pickups,deliveries}` based on recorded pickup/completion timestamps. The existing `GET /donations/summary` preserves its status/unit totals; `?groupBy=category` returns `{data:[{category,count}]}`. Historical record endpoints remain cursor paginated. Dashboard and profile previews request one bounded page rather than collecting history.

Allergens are donor declarations. UNKNOWN means information is unavailable or incomplete; NONE means none are declared, without certifying safety. Known allergens can coexist with UNKNOWN; NONE cannot coexist with other declarations. The donation form omits Allergens and Storage History controls and the details view omits their declaration rows. New donations submit UNKNOWN; edits retain saved values. Existing known-allergen warnings and server safety validation remain in place.

Food categories use the existing database enum values only: COOKED, BAKERY, PRODUCE, VEGETABLES, FRUITS, GRAINS, DAIRY, PREPARED_MEALS, BAKED_GOODS, CANNED_FOODS, BEVERAGES, SNACKS, OTHER. Already-open Indian-category submissions and filters normalize to existing categories before validation/persistence; BREAKFAST_TIFFINS and RICE_BIRYANI map to COOKED. No enum migration is required.
