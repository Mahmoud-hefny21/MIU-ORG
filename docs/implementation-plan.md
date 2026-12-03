# MIU Smart Queue implementation plan

| Phase | Scope | Files |
| --- | --- | --- |
| Foundation | React/Vite, Express, MySQL schema, MIU assets and theme tokens | `package.json`, `vite.config.js`, `server/schema.sql`, `public/brand/`, `src/styles.css` |
| Customer journey | Applicant and student access, separate queues, Registrar routing, arrival windows and QR tickets | `src/Welcome.jsx`, `src/Customer.jsx`, `server/auth.js`, `server/queue.js` |
| Staff and administration | Arrival verification, Registrar handoff, restricted Next, capacity and hours | `src/Operations.jsx`, `server/index.js` |
| Integrations | Google Workspace sign-in, PWA, OneSignal opt-in and queue calls | `src/integrations.js`, `server/push.js`, `public/manifest.webmanifest`, `public/app-worker.js` |
| Validation | Role boundaries, room routing, capacity conflicts, idempotency, QR and queue progression | `test/queue.test.js` |

## Local policy

Demo and local operation use Africa/Cairo, same-day slots, 30-minute windows, a default capacity of eight and a provisional five-minute service duration. Staff call checked-in tickets by queue number. The demo uses the current Cairo date and a fixed morning clock for booking. The browser refreshes queue and ticket state every ten seconds. MySQL stores accounts separately and updates the local queue snapshot under an InnoDB row lock, so concurrent requests recheck capacity and numbering before commit. Local password accounts and advising invitations are provisioned with the CLI. The local snapshot design is intended for evaluation.

## MIU integration contract to confirm

- Identify the authority that allocates numbers for online and physical tickets for each service, the identifiers and ordering rules, and whether bookings reserve a future position. Provide a test environment with examples of both channels.
- Agree how an online reservation gets an authoritative number and how physical ticket, arrival and Next events enter the app. Specify authenticated transport, idempotency, ordering, replay, conflict reconciliation and outage behavior.
- Confirm whether the campus Next workflow is invoked through an API or publishes events. Define authorization, assignment per service and the expected state transition when a desk becomes free.
- Provide the applicant identity source, advising invitation source and staff provisioning policy. Confirm the official slot schedule, capacity, eligibility, exceptions, expiry and record retention.
- Define the operational audit policy, access scope and monitoring before campus rollout.

Azure is the working interpretation of “Azura”. Express can use a TLS-enabled MySQL connection on Azure if that is the intended provider. The current deliverable runs locally.

## Local API boundaries

`/api/session` handles authentication and current identity. `/api/services` exposes only services available to the current account and accepts reservations with an idempotency key. `/api/tickets` scopes ticket details and QR images to their owner. `/api/operations` exposes the actions and data assigned to the signed-in staff role. `/api/push` exposes that user's opaque OneSignal alias.
