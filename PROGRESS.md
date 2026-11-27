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
