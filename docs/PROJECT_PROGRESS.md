# Admissions implementation progress

| Phase | Status and evidence |
| --- | --- |
| 0 Audit | Repository audit, requirements matrix, implementation plan, and baseline artifacts recorded. Owner selected configurable numbering and assignment-only cutover after account mapping. |
| 1 Foundation | Verified student membership, lifecycle history, season/team scope and Office access. Authorization and revision tests passed. |
| 2 Team | Workbook preview and confirmation, directory and membership history. HTTP/domain and desktop worksheet checks passed. |
| 3 Tasks | Batches and exceptions, daily builder, scoped grants, attendance, correction review and report. Test suite, mobile and SQL transaction checks passed. |
| 4 Operations | Existing check-in extends to live handoff, separate preparation and atomic file claims. HTTP and browser checks passed. |
| 5 Queue | Configurable services, room allocation and walk-ins, shared staff queue, skip/return and transactional transfer. Existing regression and concurrent HTTP tests passed. |
| 6 Events | Event planning and recorded days, scoped announcements, in-app notices and existing OneSignal delivery interface. Domain recipient tests passed. Hosted push still needs staging. |
| 7 UI and reports | Role workspaces, report filters and exports, desktop/mobile captures and adapted design primitives. Fixture browser verification passed. |
| 8 Final | Full regression, build and local SQL check completed. Remaining deployment verification is recorded in TESTING_REPORT.md. |

## Files

- Updated existing entry points and behavior in server/admin.js, server/reservation-report.js, server/auth.js, server/index.js, server/push.js, server/queue.js, src/Admin.jsx, src/Customer.jsx, src/Operations.jsx, src/Queues.jsx, src/Registrar.jsx, src/Ushers.jsx, src/components.jsx, src/main.jsx, src/role-labels.js and src/routes.jsx.
- Added focused server modules for Admissions membership, scheduling, import, attendance export, communications, dashboard, operation access and handoff. Added server/operations.js for existing operational APIs and server/service-catalog.js and server/queue-numbering.js for shared configuration and allocation.
- Added dedicated Office and team views, shared task, import, dashboard and communications views, and contextual visit, preparation and file controls.
- Added Admissions tests in test, isolated fixtures and verification scripts in scripts, documentation and captures in docs.
- Existing business routes, authentication model, SQL adapters, branding assets and deployment configuration remain in their existing locations.

## Cleanup and simplification (2026-12-06)

- Schedule page rebuilt around task cards (tap a name, then a task; drag on desktop) with Daily tasks, Batches, Task types and Attendance tabs. Members see only their task, team distribution and attendance.
- Admissions pages keep the open page in `?view=` for refresh, links and Back.
- Fixed: Excel annual renewal flag was never sent to the server; Excel hyperlink/rich-text cells were rejected; staff queue "Waiting" counted the ticket being served; Admin "System Health" always showed Operational; duplicate event creation after save; directory search crash on empty fields; misleading "Today"/"Absent" dashboard labels.
- Deleted: unused `AdminInsights` component, about 330 lines of unused CSS, unneeded exports, `docs/ADMIN_IMPLEMENTATION_PLAN.md` (merged into `docs/IMPLEMENTATION_PLAN.md`, renamed from `implementation-plan.md`) and `docs/screenshots/dashboard-review`.
- Verified: 29/29 tests, production build, and a fixture browser pass for Leader, Member, Admissions Office, Registrar staff and Admin pages.
- Team roles simplified: leaders and assistants open straight to daily tasks (no separate Overview or Reports); members get one "My day" page (task, team distribution, attendance) plus Team and Updates.
