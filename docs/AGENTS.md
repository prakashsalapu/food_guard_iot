# Instructions for contributors to FoodGuard

Read SRS.md and PROGRESS.md first. Use ARCHITECTURE.md for boundaries, DATABASE.md for integrity, API.md and IOT_PROTOCOL.md for transport contracts, and UI_GUIDELINES.md for role workflows. Select a dependency-ready item in TASKS.md only after implementation is authorized. The current deliverable is documentation.

1. Preserve source FR/NFR/AT identifiers. If specifications conflict, record the discrepancy and proposed resolution in PROGRESS.md; obtain decision-owner approval for changes to custody, privacy, quantity, safety or pilot scope.
2. Keep one Express backend with feature modules and one PostgreSQL database. Put business decisions in services reused by HTTP commands, MQTT handlers and scheduled jobs. Use Prisma migrations with reviewed SQL for PostGIS and database-only constraints.
3. Enforce role, approval, ownership, assignment and current state on the server. Recheck on socket emission and command commit. Never accept a client-supplied role, outcome, telemetry assignment or risk score as authority.
4. Couple outcome, capacity, audit and notification writes transactionally. Preserve historical assignments and rule versions. Use unit-aware decimals and server time. Do not infer accepted quantities from posted lots.
5. Keep simulated devices and demonstration rules isolated and visibly labelled. No automated certification of food safety; never silently clear a hold. Exclude physical firmware and hardware changes.
6. Keep credentials out of code, examples, commits and telemetry logs. Use synthetic fixtures. Limit GPS collection to consented foreground sharing during custody.
7. For each implementation change, update contracts and affected tests together. Run the relevant TESTING.md gates. Record actual command, build, outcome and evidence in PROGRESS.md. Mark a task done only when its exit criteria pass. A design review is not runtime evidence.
