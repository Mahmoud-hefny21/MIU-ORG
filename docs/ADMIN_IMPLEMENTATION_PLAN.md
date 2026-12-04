# Admin implementation plan

The existing Express routes, React sidebar, SQL-backed queue snapshot, Google/password authentication, Admissions workspace, and styled Excel exports remain the integration points. MySQL and Azure SQL serialize queue writes; operational entities are embedded in a snapshot, so filtering a snapshot is not indexed database search.

| Phase | Scope and verification |
| --- | --- |
| 1 | Audit routes, stores, authentication, live updates, and existing tests. Baseline 24 passing tests in 3.63 seconds. |
| 2 | Add measured overview metrics, room activity, booking-day chart, alert conditions and direct routes. Verify admin authorization and empty states. |
| 3–5 | Add redacted booking inspection and a timeline from recorded events. Reuse Admissions roster, attendance, rooms, services, and file workflows. Expand account and booking mutations only with lifecycle and permission tests. |
| 6–8 | Build search and controls using supported access and authoritative data. Provider monitoring, backup and recovery require verified provider integration. No fabricated operational data. |
| 9–10 | Run regression and browser checks, document gaps, and prepare supervised pilot scenarios. |

## Local implementation status

The overview at `/staff/overview` shows room totals for the current day, seven calendar days of measured booking and check-in activity, file and publishing alerts, and current snapshot-read duration. The date selector changes the reservation summary. Historical records without a creation timestamp are excluded from booking activity. Use `/staff/bookings` to inspect paginated visits and recorded events, and `/staff/controls` to pause or resume new online bookings and new walk-ins. The controls require Admin access and confirmation, reject a stale value, and record the change in the same transaction.

The automated suite covers Admin authorization, redacted booking data, and the pause controls. The full upgrade remains in progress. Remaining work includes booking lifecycle changes, account lifecycle and session controls, global search and commands, incident and audit interfaces, broader analytics, maintenance and recovery workflows, provider-backed monitoring, readiness and pilot dashboards, and browser acceptance testing.
