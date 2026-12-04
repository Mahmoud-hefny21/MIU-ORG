# Admissions architecture

The Admissions workspace extends the React and Express application. Vite lazy-loads the Office and team workspaces. The booking, ticket, staff, admin and help routes retain their existing entry points.

```mermaid
flowchart LR
  C["Student and applicant"] --> WEB["React workspace"]
  T["Usher, leader and assistant"] --> WEB
  S["Service staff, Office and Admin"] --> WEB
  WEB --> AUTH["Express session and origin checks"]
  AUTH --> AD["Admissions API"]
  AUTH --> OP["Queue and operations APIs"]
  AD --> RULES["Membership, scheduling, communications and reports"]
  OP --> RULES
  OP --> Q["Queue, handoff and numbering"]
  RULES --> DB["Transactional MySQL or SQL Server store"]
  Q --> DB
  AD --> PUSH["OneSignal delivery"]
  OP --> PUSH
```

| Entry point | Presentation | Shared server modules |
| --- | --- | --- |
| /home, /services, /tickets | Customer.jsx, Advising.jsx, Welcome.jsx | index.js, auth.js, queue.js, service-catalog.js |
| /admissions, team member | AdmissionsTeam.jsx, AdmissionsScheduling.jsx, AdmissionsTaskBuilder.jsx | admissions-membership.js, admissions-scheduling.js, admissions-attendance-report.js |
| /admissions, Leader or Assistant | Same team implementation with scoped controls | admissions.js, admissions-import.js, admissions-dashboard.js |
| /admissions, Office or Admin | AdmissionsOffice.jsx and AdmissionsConfiguration.jsx | admissions.js, service-catalog.js, queue-numbering.js |
| /staff/* and contextual Admissions Operations | Operations.jsx, Ushers.jsx, Registrar.jsx, Queues.jsx, AdmissionsVisits.jsx, AdmissionsFileRequests.jsx | operations.js, admissions-operation-access.js, admissions-handoff.js, queue.js |
| Events, team announcements and notices | AdmissionsCommunications.jsx, MembershipImport.jsx for separate workbook workflow | admissions-communications.js, admissions-import.js, push.js |
| Administration, account provisioning and reports | Admin.jsx, Profile.jsx | admin.js, auth.js, reservation-report.js |

Polling uses a scoped authenticated endpoint every ten seconds while the pane is visible. A tab returning to the foreground or reconnecting refreshes immediately. Each pane accepts only one pending refresh and drops responses from superseded effects. Authorization failures clear stale data. OneSignal carries generic notices, while the authoritative notification text is scoped in the application.

Transactional handlers check permission, allowed transition and record revision against the same state under the database lock. Excel reports are generated from a committed read outside that lock. Membership workbook parsing runs in a lazy browser chunk, and the server validates normalized rows and confirmation scope.

Create future Excel downloads with `createReportWorkbook` and `addReportSheet` from `server/excel-template.js`. The shared functions apply the existing reservation report theme. Use explicit column formats for dates and identifiers. Keep the Members workbook headers in row 1 so the import accepts the downloaded template.
