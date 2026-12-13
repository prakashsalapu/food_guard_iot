# Public homepage

The homepage redesign is a standalone presentation milestone. Functional roadmap work remains paused; this change does not close Phase 7 or start Phase 8.

`frontend/src/LandingPage.tsx` preserves the existing route entry and exports `landing/Homepage.tsx`. The homepage owns its navigation, hero, capability strip, problem narrative, participant connection diagram, six-step workflow, feature bento, planned IoT architecture, role previews, participation links, delivery lifecycle, FAQ and closing invitation. `landing/content.ts` holds workflow, role-preview and FAQ copy; `landing/Previews.tsx` holds reusable brand, schematic map and miniature workspace compositions.

## Presentation boundaries

- Styles are scoped to `.foodguard-home` and `home-*` classes in `landing/homepage.css`. Shared authentication and dashboard styling and route guards are unchanged.
- The homepage uses self-hosted Plus Jakarta Sans for headings and existing self-hosted Inter for body text. Motion for React handles entrance and viewport reveals. CSS handles hover and dialog transitions. Both honor reduced-motion preferences.
- The brief specified natural imagery, but the repository has no suitable local photographs or public screenshots. The implemented alternative uses HTML/CSS/SVG product visualizations and an editorial typography composition. No external stock images, map tiles or font services are requested.
- All records, schematic locations and workspace previews are labelled illustrative. They are static presentation content and never enter donation, delivery or telemetry services. No authenticated production records are queried for previews. Existing global session initialization is unchanged.
- Device registration and pairing are described as available. Live MQTT ingestion, monitoring updates, risk evaluation and alerts are explicitly planned. No fabricated measurements, accuracy claims, food-safety certifications, statistics, testimonials or partnerships are shown.
- The monitoring architecture displays SHT40, BME688, MQ-2 and buzzer alongside ESP32, HiveMQ Cloud, backend and dashboard. Buzzer is an output, not a sensor. The lifecycle preserves AWAITING_CLAIM, ASSIGNED, PICKED_UP, IN_TRANSIT and DELIVERED/REJECTED, with hold review and eligible pre-pickup cancellation explained.
- Public CTAs use existing `/register`, `/register/donor`, `/register/orphanage`, `/register/volunteer` and `/login` routes. No public administrator registration is introduced. FAQ explains account eligibility and currently unavailable verification delivery.
- The existing independent health query, pending/error/connected states and Retry action remain in the footer. The homepage stays usable during an API outage.

## Interaction and verification

Desktop navigation observes visible sections and uses anchors with sticky-header offsets. Mobile navigation uses a native modal dialog, explicit focus wrapping, Escape handling and trigger-focus restoration. The product switcher implements the tab/tabpanel pattern with roving tabindex, arrow keys, Home and End. Workflow buttons expose pressed state and update a labelled polite region. FAQ uses native details/summary. A skip link and visible keyboard focus are provided.

From `frontend`, run:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
node node_modules/@playwright/test/cli.js test --config tests/homepage/playwright.config.ts
```

The separate homepage Playwright configuration starts Vite on localhost:5185 and uses installed Edge. Tests intercept public health and anonymous session-bootstrap responses only; they do not contact a database or load private accounts. They exercise preview tabs, workflow, FAQ, existing donor registration, mobile focus/Escape/anchor navigation, five viewport widths and health retry. Screenshots are written under ignored `frontend/test-results/homepage/`.

These presentation checks do not establish live API authentication, a full WCAG audit, screen-reader behavior, 200% browser zoom, or hardware integration. Existing application integration gates remain separate. The production build retains upstream Zod annotation and large-chunk warnings; global application bundle splitting is outside this homepage milestone.
