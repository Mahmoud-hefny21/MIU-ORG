# MIU Smart Queue implementation plan

| Phase | Scope | Files |
| --- | --- | --- |
| Foundation | React/Vite, Express, MySQL schema, MIU assets and theme tokens | `package.json`, `vite.config.js`, `server/schema.sql`, `public/brand/`, `src/styles.css` |
| Customer journey | Applicant and student access, separate queues, Registrar routing, arrival windows and QR tickets | `src/Welcome.jsx`, `src/Customer.jsx`, `server/auth.js`, `server/queue.js` |
| Staff and administration | Arrival verification, Registrar handoff, restricted Next, capacity and hours | `src/Operations.jsx`, `server/index.js` |
| Integrations | Google Workspace sign-in, PWA, OneSignal opt-in and queue calls | `src/integrations.js`, `server/push.js`, `public/manifest.webmanifest`, `public/app-worker.js` |
| Validation | Role boundaries, room routing, capacity conflicts, idempotency, QR and queue progression | `test/queue.test.js` |

## Local policy

The site uses Africa/Cairo, today and tomorrow booking, 30-minute windows, a default capacity of eight and a provisional five-minute service duration. Staff call checked-in tickets by queue number. The browser refreshes queue and ticket state every ten seconds. MySQL and SQL Server lock the queue state during writes, so concurrent requests recheck capacity and numbering before commit. The administrator provisions applicant credentials and assigns MIU Google accounts to their roles.

## MIU integration contract to confirm

- Identify the authority that allocates numbers for online and physical tickets for each service, the identifiers and ordering rules, and whether bookings reserve a future position. Provide a test environment with examples of both channels.
- Agree how an online reservation gets an authoritative number and how physical ticket, arrival and Next events enter the app. Specify authenticated transport, idempotency, ordering, replay, conflict reconciliation and outage behavior.
- Confirm whether the campus Next workflow is invoked through an API or publishes events. Define authorization, assignment per service and the expected state transition when a desk becomes free.
- Provide the applicant identity source, advising invitation source and staff provisioning policy. Confirm the official slot schedule, capacity, eligibility, exceptions, expiry and record retention.
- Define the operational audit policy, access scope and monitoring before campus rollout.

Azure is the working interpretation of “Azura”. Express can use a TLS-enabled MySQL connection on Azure if that is the intended provider. The current deliverable runs locally.

## Local API boundaries

`/api/session` handles authentication and current identity. `/api/services` exposes only services available to the current account and accepts reservations with an idempotency key. `/api/tickets` scopes ticket details and QR images to their owner. `/api/operations` exposes the actions and data assigned to the signed-in staff role. `/api/push` exposes that user's opaque OneSignal alias.

## Admissions upgrade

| Gate | Work and dependencies | Evidence required |
| --- | --- | --- |
| 0 | Trace customer and operator paths, inspect both adapters, establish fixture baseline, resolve numbering and legacy role policy | Audit, requirements matrix, desktop and mobile captures |
| 1 | Layer verified student memberships and seasons onto existing sessions. Centralize scope and lifecycle authorization. Preserve audit history. | Tests for promotion, removal, reinstatement, conflicts and role isolation |
| 2 | Extend lifecycle with an ExcelJS preview and revision-checked confirmation, directory and history | Import replay, identifier fidelity and report verification |
| 3 | Add schedule and batch exceptions, task definitions and draft/publication, attendance sources, correction review, task grants and Excel export | Verify date uniqueness, revision conflicts, mobile editing and permission expiry |
| 4 | Extend existing arrival and room views with scoped handoff fields, preparation and atomic file claim | Outside-to-room-to-staff workflow and claim race |
| 5 | Add service configuration, connected walk-in check-in, staff-owned claims, skip/return and transfers | Independent booking regression, numbering agreement and failed-transfer rollback |
| 6 | Extend scheduling for events. Add scoped announcements, deduplicated notifications and WhatsApp copy | Recipient checks and attendance deduplication |
| 7 | Build team and office views with existing workspace components, scoped reporting and after captures | Role access, accessibility and desktop/mobile review |
| 8 | Verify nonproduction SQL adapters, browsers, performance, concurrency and documentation | Full regression and explicit release gaps |

### Migration and release

Membership uses a backward-compatible namespace in the existing transactional state during the first gate. Missing data means no membership. Current account IDs and sessions remain authoritative. Existing SQL adapters commit or roll back the namespace with queue data. Keep the original SQL payload and account tables backed up before rollout. Reverting to an earlier application version leaves the additive data readable by the upgraded version after redeployment.

Owner decision: Configure room ranges, optional prefixes and reset rules through Admin and Admissions Office. Keep existing numbering where no rule is present. The transactional queue allocator remains the only source for reservation, walk-in and transfer numbers. At cutover, convert or disable mapped legacy accounts and require published assignments. The implementation adds Operations and configuration controls without enabling cutover or setting numbering in any deployed environment.
