# Admissions requirements traceability

P0 is release-critical. P1 is core workflow support. P2 is supplemental. Gates and dependencies are detailed in implementation-plan.md.

| Master section | Existing coverage and status | Change / files / data | Dependency and priority | Acceptance evidence |
| --- | --- | --- | --- | --- |
| 1–4 | Existing app and native role files. Audited and implemented | Preserve routes and design. Extend role workspaces. Maintain file map and captures | All gates, P0 | Baseline/updated builds, 23 tests and browser captures |
| 5 | Single base account role | Add scoped verified membership through admissions routes and shared authorization. Add lifecycle records | Gate 1, P0 | Membership and concurrent HTTP tests passed |
| 6 | ExcelJS reservation exports only | Add import preview, confirmation, directory and import history | Gate 1, P1 | Replay, duplicates and leading zero checks passed |
| 7 | Cairo clock and service hours | Add seasons, batches, expected schedule and exceptions | Gate 1, P1 | Calendar boundary and archive tests |
| 8–10 | No task or attendance records | Add task builder, revisioned publication, daily attendance, grants and coverage | Gate 2, P0 | Unit, SQL and mobile publication checks passed |
| 11 | Reservation reports | Add correction requests and scoped attendance workbook | Gate 3, P1 | Approval audit and database totals |
| 12 | OneSignal queue-call notifications | Add events, directory, announcements and scoped delivery | Gates 2–3, P2 | Deduplication and recipient tests |
| 13–16 | Booking, QR, late admission, routing and Registrar handoff | Extend queue/services and arrivals/room JSX. Add operational identity fields, walk-in and preparation | Gate 3, P0 | HTTP check-in, file readiness, transfer and reservation regression passed |
| 17 | No file requests | Add transaction-protected request and claim workflow | Gate 4, P1 | Concurrent HTTP claim and duplicate tests passed |
| 18 | Serialized progression, one current ticket per service | Add room/staff ownership, skip/return and transfer history | Numbering decision, P0 | Shared calls, skip/return and rollback checks passed |
| 19 | Admin/operations reports | Add scoped team and office views and exports | Gates 1–6, P1 | Cross-team denied and measured wait report |
| 20–21 | Transactional SQL aggregate and scoped polling | Add version checks, scoped reads, validation and performance instrumentation | All gates, P0 | Local SQL Server and scoped API checks passed. MySQL, hosted push and load pending |
| 22–26 | Unit and fixture HTTP regression with existing documentation | Honor gates, document and verify artifacts, capture browser evidence and clean verified dead code | All gates, P0 | Testing report and release checklist |
