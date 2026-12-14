# FoodGuard software requirements

Design baseline · 27 November 2026 · Draft for stakeholder approval

## Purpose and scope

Coordinate one surplus-food lot from posting to documented receipt or disposal. Deliver a responsive web prototype, relational database, broker integration and a Node.js virtual device. Hardware, wiring, firmware, payments, native apps, split allocations and machine-learning classification are outside this release. Use synthetic data and simulation for demonstration.

## Functional requirements

- **FR-01** Users shall register as donor, orphanage or volunteer, verify email, sign in, sign out and reset passwords. Admin accounts shall be provisioned separately.
- **FR-02** The server shall enforce role and resource ownership checks on every API and socket subscription. Public participants with verified email may perform operational actions without account review; unverified or suspended accounts shall not. Administrators require separate provisioning.
- **FR-03** Admin shall suspend or reactivate accounts, manage devices, inspect all operational records and resolve incidents. Administrative changes shall be audited.
- **FR-04** Donor shall create and manage own donations, see assigned delivery progress and receive status notifications.
- **FR-05** Orphanage shall maintain capacity, location and contact information; view eligible donations, request food, track assigned deliveries and confirm or reject receipt.
- **FR-06** Volunteer shall maintain availability, view eligible jobs, claim assigned work, record pickup, pair a device, share location and report delivery exceptions.
- **FR-07** Donor shall submit food category, description, servings or weight with unit, preparation time, declared use-by time, allergens (including unknown), storage history, pickup coordinates and optional photo. Reject invalid or expired submissions.
- **FR-08** System shall match eligible orphanages by capacity and distance (default 5 km, configurable) and notify eligible volunteers. Exact addresses shall be disclosed only to assigned parties.
- **FR-09** Orphanage shall request an available donation. First eligible accepted request reserves it atomically; concurrent requests shall not allocate the same donation twice.
- **FR-10** An eligible volunteer shall claim a reserved delivery atomically. The system shall prevent duplicate active assignments and support cancellation or reassignment before pickup.
- **FR-11** Volunteer shall record pickup time, checklist, packaging condition and device assignment. Missing required inspection or device assignment shall prevent monitored transit.
- **FR-12** Volunteer shall share consented foreground GPS updates. Dashboard shall show last update time and stale status; denial of permission shall be handled explicitly.
- **FR-13** Recipient shall inspect food and confirm receipt using an expiring single-use OTP or reject with reason and quantity. OTP shall be rate-limited and stored hashed.
- **FR-14** Expired donations shall become unavailable. During transit, expiry, serious alerts or missing monitoring shall place delivery on hold for review; no automatic safe clearance.
- **FR-15** System shall record distributed and rejected quantities, reason and disposal outcome. Reports shall avoid double-counting and distinguish servings from weight.
- **FR-16** System shall persist notifications for matching, assignment, pickup, alerts, cancellation and completion; push failures shall not roll back business transactions.
- **FR-17** Admin shall register unique device identifiers and provision per-device broker credentials. Volunteer shall pair an available device with one active delivery using its code or QR.
- **FR-18** Backend shall subscribe to telemetry topics, validate schema and device assignment, persist valid readings and reject unauthorized or malformed messages.
- **FR-19** Backend shall deduplicate by device ID, boot ID and sequence number. Late readings shall be stored with capture time but shall not overwrite a newer live reading.
- **FR-20** Authorized dashboards shall show temperature, relative humidity, gas resistance, MQ-2 raw ADC, pressure, buzzer state, capture time and connectivity status, with historical charts.
- **FR-21** System shall evaluate configurable, versioned food-category risk rules using time, temperature excursions and experimental gas trends. Unvalidated rules shall be labelled demonstration-only.
- **FR-22** System shall record warning and critical alerts, notify assigned parties and allow acknowledgement. Acknowledgement shall not clear a hold; resolution requires documented authorized review.
- **FR-23** Dashboard shall mark telemetry stale after 45 seconds without a new reading (proposed default). Device offline or invalid sensor data shall never display as normal or safe.
- **FR-24** Device shall report its buzzer state. The hardware interface shall support autonomous local warning and buffered replay after reconnection; firmware implementation is outside this SRS.
- **FR-25** A Node.js simulator shall publish the same MQTT schema for normal, abnormal, missing, duplicate and delayed readings and reconnect scenarios. Simulation shall be clearly labelled and isolated from real deliveries.

## Quality requirements

- **NFR-01** Prototype target: 100 concurrent web sessions and 20 devices publishing every 15 seconds; test under representative load.
- **NFR-02** Target p95 API response below 500 ms for ordinary reads and telemetry display within 2 seconds of backend receipt under test load, excluding external network delays.
- **NFR-03** Use HTTPS, MQTT TLS, bcrypt password hashing, short-lived access tokens, rotated refresh tokens in secure HttpOnly cookies, CSRF protection where applicable and rate limits.
- **NFR-04** Validate all input, use parameterized queries, restrict CORS, protect secrets in environment variables and redact credentials and OTPs from logs.
- **NFR-05** Collect minimum personal data; restrict precise location to authorized parties, stop tracking after delivery, and do not collect children’s personal information.
- **NFR-06** Provide responsive layouts, keyboard navigation, accessible labels, readable contrast and status text in addition to color. Target WCAG 2.2 AA for core screens.
- **NFR-07** Use structured logs, health checks, MQTT reconnect with backoff, database backups and error monitoring. Test restoration before pilot use.
- **NFR-08** Proposed retention: raw telemetry 90 days, location 30 days, audit and donation records 1 year, subject to approved policy. Implement scheduled deletion and access controls.
- **NFR-09** Use modular backend services, migrations, environment templates, automated tests and CI. No credentials committed to Git.
- **NFR-10** No interface shall imply guaranteed food safety. Use human review and validated food handling policies before any live distribution.

## Source acceptance criteria

- **AT-01** (FR-01–06): Each role signs in; cross-role and cross-owner access returns 403, including socket joins.
- **AT-02** (FR-07–10): Valid donation triggers matching; simultaneous requests and claims result in exactly one allocation. Expired donation cannot be claimed.
- **AT-03** (FR-11–16): Complete pickup-to-receipt flow; invalid OTP rejected; rejection and cancellation recorded; quantities reconcile.
- **AT-04** (FR-17–20): Simulator publishes 100 unique messages; each valid reading persists once and appears only in authorized dashboards.
- **AT-05** (FR-19,23–25): Duplicate, delayed, malformed and wrong-device messages handled; disconnect marks stale; replay does not replace newer values.
- **AT-06** (FR-21–24): Simulated warning creates alert; critical condition holds delivery; acknowledgement alone cannot resume it; buzzer status displayed.
- **AT-07** (NFR-01–10): Load, security, accessibility, retention and backup restoration tests meet agreed targets; UI contains no safety certification claim.

## Binding workflow for this draft

The donor posts one lot in SERVING or KG. The first eligible orphanage request wins in a single transaction, without waiting for donor approval. Create the delivery at reservation so the volunteer has a job to claim. Volunteer discovery at posting is informational. Claim opens after reservation. Use-by is a hard deadline evaluated on every command, even if a scheduler is late.

| Command | Donation before → after | Delivery before → after | Guard and side effects |
|---|---|---|---|
| Publish | new → AVAILABLE | — | Approved donor, complete validated form, future use-by. Match in radius. |
| Request | AVAILABLE → RESERVED | new → AWAITING_CLAIM | Approved recipient has remaining capacity in the same unit. Reserve capacity. |
| Claim | RESERVED | AWAITING_CLAIM → ASSIGNED | Available eligible volunteer with no active job. |
| Release volunteer | RESERVED | ASSIGNED → AWAITING_CLAIM | Assigned volunteer or admin before pickup. End pairing and notify eligible substitutes. |
| Cancel reservation | RESERVED → AVAILABLE or EXPIRED | AWAITING_CLAIM/ASSIGNED → CANCELLED | Recipient or admin before pickup. Release capacity and pairing, retain attempt history. Rematch only if available. |
| Withdraw lot | AVAILABLE/RESERVED → CANCELLED | active attempt → CANCELLED if present | Donor before pickup. Release resources and notify. |
| Expire before pickup | AVAILABLE/RESERVED → EXPIRED | active attempt → CANCELLED if present | Server clock reaches use-by. Release resources. |
| Inspect and pick up | RESERVED → IN_DELIVERY | ASSIGNED → PICKED_UP → IN_TRANSIT | One transaction records both events, checklist, packaging and paired device. Start monitoring clock. |
| Hold | IN_DELIVERY | IN_TRANSIT → HOLD | Critical alert, deadline, missing monitoring or manual concern. Persist reason, notify participants. |
| Resume | IN_DELIVERY | HOLD → IN_TRANSIT | Admin records inspection and disposition, all blocking causes addressed, current valid monitoring, before use-by. |
| Receive | IN_DELIVERY → DISTRIBUTED | IN_TRANSIT → DELIVERED | Assigned recipient inspects, submits own OTP, full quantity, valid monitoring and unexpired lot. |
| Reject | IN_DELIVERY → REJECTED | IN_TRANSIT/HOLD → REJECTED | Assigned recipient records inspection, reason, full quantity and disposal outcome. Admin can close an undeliverable hold as rejected with documented disposition, never as received. |

Terminal attempts stop location and telemetry assignment, invalidate OTP and release reserved capacity. Cancellation or expiry does not count as distribution or confirmed waste. Rejections are final. A suspended participant loses all operational access immediately. Admin handles stranded assignments by release, cancellation or documented hold disposition according to phase.

## Decisions requiring confirmation

| ID | Draft assumption | Owner / approval gate |
|---|---|---|
| D1 | FoodGuard title, single institution per account, admin verifies adult organisation contacts manually. | Project guide before onboarding. |
| D2 | 5 km inclusive pickup radius for both matching roles. Orphanage capacity is concurrent receiving capacity per unit. Volunteer supplies a service point independently of live GPS. One full lot per recipient. | Operations before matching pilot. |
| D3 | First eligible request auto-accepts. Historical cancelled attempts retained. Admin may record documented disposal if recipient unavailable. | Operations before workflow sign-off. |
| D4 | Demo categories COOKED, BAKERY, PRODUCE, OTHER. Sampling 15 s, stale at 45 s. All thresholds are synthetic. | Qualified food-handling reviewer must approve categories, handling, calibration, incident authority and criteria before live distribution. |
| D5 | Email provider, sender identity, cloud budgets, map tile provider, backup recovery objectives and retention approval outstanding. | Operator before staging or collection of personal data. |
| D6 | OTP to verified recipient email; default 10 min, five attempts, one active code. Partial receipt deferred. | Recipient representative before acceptance. |
| D7 | Prototype uses a dedicated simulation environment. Live deployment is gated on independent review and physical integration outside this project. | Project guide before any live use. |

See DATABASE.md for constraints, API.md for commands, IOT_PROTOCOL.md for monitoring and TESTING.md for measurable evidence. Source baseline is FoodGuard_SRS(2).docx v1.0 including its permission matrix. The requested stack selects Railway from the source hosting alternatives.
