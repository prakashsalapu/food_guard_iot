# Delivery backlog

All implementation tasks are pending. Work in dependency order. Each row is a reviewable increment, with evidence required before closing it.

| ID | Depends on | Work | Exit evidence |
|---|---|---|---|
| M0.1 | — | Guide and operations review D1–D7, custody and permission matrix. | Decision log with owner, date and accepted/deferred status. |
| M0.2 | Draft contracts | Publish machine-readable OpenAPI, MQTT fixtures and transition test vectors. | Every endpoint maps to API.md; fixture validation and contract review. |
| M1.1 | M0.2 | Set up web/API/simulator workspaces, CI, typed env validation, local PostGIS/MQTT and test mail. | Clean checkout builds with sample non-secret configuration. |
| M1.2 | M1.1 | Migrate entities, indexes, partial uniqueness, geographic and retention support. | New DB migrates; invalid and competing inserts rejected. |
| M1.3 | M1.2 | Implement identity, approval, policy checks, role dashboards and admin provisioning. | AT-01 evidence including suspended sockets. |
| M2.1 | M1.3 | Donor form, image validation, discovery, capacity locks, notifications and auto-reservation. | Boundary-distance, capacity and request race evidence. |
| M2.2 | M2.1 | Claim, release, cancellation, expiry, pairing and custody events. | AT-02 passes; repeat attempts retain history. |
| M2.3 | M2.2 | Inspection, receipt/reject, OTP, quantity ledger. | AT-03 passes against controlled monitoring fixture. |
| M3.1 | M1.2 | Registry, broker ACL, isolated virtual simulator and scenario runner. | Reproducible sample streams with seed and boot IDs. |
| M3.2 | M3.1, M2.2 | MQTT persistence, replay handling, risk evaluation, alerts and hold guards. | AT-04–06 pass using broker, clock and real Postgres. |
| M4.1 | M2.3, M3.2 | Authorized sockets, reconnect snapshots, GPS, inbox, FCM, maps, charts and reports. | Four-role browser walkthrough; outages preserve outcomes. |
| M5.1 | M4.1 | Load, accessibility, privacy, retention, restore drill and regression suite. | AT-07 report and disposition of failures. |
| M5.2 | M5.1 | Stage Vercel, Railway, Supabase PostGIS, HiveMQ, FCM, Cloudinary and email; configure origins, secrets, migrations and rollback. | Staging smoke test, simulator isolation, backup restore evidence and project-guide demo. |

A demo can proceed with documented synthetic thresholds. Live operational use depends on D4/D5/D7 approval. Firmware, sensor calibration work and real-device commissioning are separate from these milestones.
