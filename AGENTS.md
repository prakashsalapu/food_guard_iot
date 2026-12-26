## Strict Scope and Token Efficiency

- Execute only the explicitly requested task.
- Do not expand the task scope independently.
- Inspect only directly relevant files.
- Do not repeatedly scan the repository.
- Reuse existing working implementations.
- Do not refactor unrelated code.
- Do not fix unrelated issues without permission.
- Do not install dependencies unless essential.
- Do not create unnecessary files, scripts or documentation.
- Do not repeatedly execute successful tests.
- Run only relevant tests unless a full regression is requested.
- Do not start pending milestones automatically.
- Do not modify database schemas unless required and authorized.
- Preserve existing functionality, security and safety rules.
- Keep reasoning, progress updates and final responses concise.
- Report unrelated issues in one line instead of fixing them.
- Ask for permission before expanding the scope.
- Stop immediately when the requested task is completed.

IoT integration (F5) is deferred until explicitly requested.

## Environment files

- Keep `backend/.env` and `frontend/.env` as the only active environment files in the repository, with one sanitized `.env.example` per application. Do not create mode-specific, test, backup, or simulator `.env` files.
- Use explicitly supplied process environment variables for isolated development and tests. Never fall back to runtime credentials or run write-capable tests against production; validate the non-production target before connecting.
- Preserve distinct credentials in an access-restricted location outside the repository before removing any environment file. Never print or commit secrets.

Do not execute tests or perform a project audit for this instruction update.

## Mandatory stability and regression protection

- Backend instability blocks dependent integration verification and production release, not independent frontend styling and isolated testing. Establish and report the applicable baseline.
- Stop development only when a confirmed issue directly affects the requested changes or creates a security, data integrity, or safety risk. Continue safely executable work while documenting unrelated blockers.
- Clearly distinguish implementation completion from integration verification and production readiness.
- Before each implementation, inspect the affected modules and their dependencies, and establish the applicable baseline, including service health and critical authentication and connectivity checks when available.
- Make minimal, isolated changes; preserve existing API contracts, authentication, authorization, multi-device login, and previous reliability fixes. Add a regression test for each confirmed defect.
- After every implementation, including unrelated changes, run critical authentication and connectivity checks and tests appropriate to the change; record failures and checks that could not be performed. Run broader checks when requested.
- Verify running services remain healthy and watch for unexpected backend restarts or termination. Never leave localhost serving partially implemented or incompatible code.
- For local manual verification, start the existing paired mode with `npm run dev:local` from `backend` (or `npm --prefix backend run dev:local` from the repository root) and keep its terminal open. It reuses the running FoodGuard frontend on port 5173 when available and runs the backend without a watcher. Restart the paired command after backend source changes. Ordinary `npm run dev` watches imported generated Prisma files and can restart the backend during client generation or builds, interrupting in-flight requests. Confirm backend readiness and frontend health after generation or builds.
- Validate real runtime behavior when feasible; do not claim completion solely from mocked tests, lint, typechecks, or builds. Report manual verification and any blockers separately.
- If a change causes a regression, repair or revert only the responsible change before proceeding. Do not weaken security or perform unauthorized database writes, migrations, resets, or deployments.

## P0 performance and runtime regression prevention

- Establish a live baseline during critical runtime regressions and identify a confirmed cause before changing affected behavior or reverting a commit. Preserve user changes; independent frontend work may continue as described above.
- Inspect real browser console and network failures, backend errors, service readiness, database pool pressure and recent Git changes when available. Distinguish observations from hypotheses and record inaccessible evidence.
- Measure equivalent before/after request counts, latency, image transfers and console errors where feasible; never infer production improvements from unit tests or incomparable runs.
- Protect cached data during temporary failures while enforcing authorization expiry and immediate revocation on access denial. Avoid repeated protected-image downloads and retain the existing image architecture.
- Test session refresh and multi-device authentication, Socket.IO listener lifecycle, mandatory delivery GPS, route updates and cross-role synchronization when affected. Avoid unnecessary polling, invalidation, map remounts and GPS watchers.
- For full regression requests, run both application suites, lint, typechecks and builds; investigate failures without weakening tests or safety contracts. Report actual role workflow and runtime verification separately from automated checks.
- Keep existing local services healthy and avoid generation or restarts that interrupt live requests. Never use production-linked credentials for write-capable tests; use a verified isolated target.
