# Admissions testing report

## Results

| Verification | Evidence |
| --- | --- |
| Baseline regression | 15 tests passed in 4.73 seconds before implementation. |
| Updated regression | 23 tests passed in 4.57 seconds. Includes the original queue, QR, replacement, duty and report tests. |
| Production build | Passed in 5.10 seconds. Main JS grew from 93.30 to 96.03 kB gzip and main CSS from 13.64 to 13.75 kB gzip. The build warns about the 270.75 kB gzip ExcelJS workbook reader, which loads when a workbook is previewed. |
| Isolated HTTP concurrency | Two room claimants get one success and one conflict. Two staff get separate entries. A failed destination allocation retains the original label and room. A caller cannot complete another staff member's active entry. |
| Disposable local SQL Server | Two connections attempted a publication and received one success and one revision conflict, in 7.7 ms total. An intentionally failed mutation rolled back. Across 25 fixture reads, median was 1.1 ms and p95 was 2.2 ms. The disposable test database and login were cleaned up. |
| Playwright with Chrome | Desktop and touch-sized mobile layouts. Office roster creation, workbook download, invalid template handling, populated workbook preview and confirmation, mobile task selection and publication, refresh persistence, preparation, staff call, offline/reconnect, dark mode and viewport overflow checks passed. |
| Baseline and updated API sampling | 50 warmed sequential localhost requests against the same empty staff fixture. Median and p95 were 5.56 and 6.89 ms before, and 5.25 and 6.25 ms after. The JSON response grew from 269 to 417 bytes. These fixture figures do not establish production capacity. |

The regression suite verifies existing independent service bookings, supported routes, role denial, verified student activation, removal/reinstatement, scoped Office messages, off-season events, one attendance day per date, correction review, leading-zero IDs, scoped exports, temporary coverage, assignment revocation, handoffs and numbering rollback.

The original regression caught a reservation idempotency defect during development. The retry lookup now scopes the request to the original service, including after a transfer. The rerun passed. Browser harness issues with fixture origin policy and an ambiguous locator were corrected before the passing runs.

## Reproduce

1. Run npm test and npm run build from the project root.
2. With Playwright available, run node scripts/admissions-browser-check.js. An external Playwright module can be supplied through ADMISSIONS_PLAYWRIGHT_MODULE. Set ADMISSIONS_BROWSER_CHANNEL to chrome for installed Chrome. The script creates an isolated in-process fixture and writes screenshots under docs/screenshots.

The mobile team check verifies that the workspace navigation is fixed at the bottom, the general Smart Queue bar is hidden on that route, and the Menu contains both team pages and Smart Queue links.

The browser check also opens Reports from the Admissions Office bottom Menu and verifies that the downloaded Excel workbook retains the shared formatting.

The customer workflow check covers Home → Services → booking → QR ticket and opening My Profile from the mobile Menu for Student and Applicant. Students linked to Admissions can open Team directly and find Services in the Menu. The administrator's Student and Applicant workspaces support booking under the signed-in administrator's identity, with role-specific tickets.
3. For the SQL Server transaction check, create a disposable localhost database named miu_admissions_test_<hex>. Supply the JSON connection settings in MIU_ADMISSIONS_SQL_TEST_CONFIG and run node scripts/admissions-sql-check.js. Clean up the disposable database afterward.
4. Compare the existing mobile booking and staff screenshots with their updated versions. Review the Office desktop, room usher mobile and Leader mobile captures at their native dimensions.

## Role walkthrough

For live access, sign in at http://localhost:5173 with the account assigned to your role. Automated checks use isolated fixtures and do not modify live records.

| Role | Verify |
| --- | --- |
| Applicant | Sign in, select an eligible service, book an arrival slot, open the ticket, and check that the owned ticket follows an authorized room transfer. |
| Ordinary MIU student | Sign in with the MIU account, keep existing eligible student services, and verify Admissions operations are denied without an active grant. |
| Junior or Senior | Open Team, confirm published tasks and attendance, submit a correction, and verify only assigned tools are available. |
| Leader or Assistant | In **Tasks & attendance**, choose a task next to each member. Choose **Unassigned** to remove a task. Verify **Save draft** and **Publish tasks**, and try dragging a member between groups in **Task board** on desktop. Mark own attendance, review a correction, export the workbook, and claim a file request. |
| Outside and room usher | Look up one ticket with QR or manual label, check it in or register a walk-in, verify the correct room sees it, and mark it ready. |
| Service staff | Join the service or authorized room, call from two sessions, hold and return an entry, and complete only an owned entry. |
| Office | Create a team and roster, preview and apply the workbook, appoint leaders, configure a service and room number rule, post a leader-only notice and verify oversight reports. |
| Admin | Verify existing accounts and queue pages, then open Admissions. Verify the assignment-only control rejects cutover while permanent usher accounts remain. |

## Release verification still pending

- The MySQL adapter, real MIU Google login, actual OneSignal delivery, and production-scale load need staging verification. This workspace has no MySQL test instance or approved staging identities and push configuration.
- Web browser evidence uses a fixture rather than the deployed site. The provisional fixture timings do not measure hosted network latency, cross-instance freshness or SQL row-lock behavior at expected season volume.
- Production room numbering rules, service URLs, roster conversion and cutover require the approved MIU settings and rollout.

## Dashboard review

Admissions Office creates teams directly from **Teams & membership**. Team creation automatically supplies a work period if none covers today; existing roster history and workbook fields still use that period internally.

The review used the same fixture roles on Chrome before and after the update. The focus was how quickly each person could find their next action.

| Step | Before and after | Finding and change |
| --- | --- | --- |
| 1. Leader assigns tasks | [Before](screenshots/dashboard-review/before/leader-mobile.png) · [After](screenshots/dashboard-review/after/leader-mobile.png) | Search and date inputs took up most of the initial view. The roster now appears sooner, with date and member filters expandable. |
| 2. Usher opens the day's work | [Before](screenshots/dashboard-review/before/usher-home-mobile.png) · [After](screenshots/dashboard-review/after/usher-home-mobile.png) | Date controls and a duplicated navigation button came before the assignment. The assignment, attendance and authorized next action now share one card. |
| 3. Outside usher checks in a visitor | [Before](screenshots/dashboard-review/before/outside-mobile.png) · [After](screenshots/dashboard-review/after/outside-mobile.png) | Lookup and check-in competed with each other. The ticket number comes first, followed by confirmation for the matching ticket. QR and walk-in entry remain available. |
| 4. Room usher prepares a file | [Before](screenshots/dashboard-review/before/room-usher-mobile.png) · [After](screenshots/dashboard-review/after/room-usher-mobile.png) | The assigned room opens from the Usher home. Marking the file ready is the primary action, with preparation and file request available separately. |
| 5. Service staff calls a ticket | [Before](screenshots/dashboard-review/before/service-staff-desktop.png) · [After](screenshots/dashboard-review/after/service-staff-desktop.png) | Queue actions competed with shift controls and export fields. Call or completion is primary, with the Excel form available on expansion. |
| 6. Office reviews daily activity | [Before](screenshots/dashboard-review/before/office-desktop.png) · [After](screenshots/dashboard-review/after/office-desktop.png) | Rooms with no activity had the same prominence as active rooms. Active rooms appear first, and Assign tasks opens the selected date. |
| 7. Admin opens queues or reports | [Before](screenshots/dashboard-review/before/admin-desktop.png) · [After](screenshots/dashboard-review/after/admin-desktop.png) | Common destinations were confined to the sidebar. Queues and reports are available beside the date filter, and account creation is expandable. |

The browser check covers mobile reflow, keyboard lookup, explicit check-in confirmation, room handoff, staff calls, assignment publication, date carryover and Excel download. The screenshots and fixture checks do not establish screen reader coverage or full accessibility compliance.
