# Database schema and migration

The existing schema has one queue aggregate in queue_state, independent account addresses and identifiers in queue_accounts, and expiring hashed sessions in queue_sessions. MySQL uses schema.sql, and SQL Server uses the initialization SQL in sql-server.js. The Admissions upgrade adds optional JSON keys and uses the existing database transaction. No schema reset or database DDL change is needed for deployment.

| Logical data | Storage and relationship |
| --- | --- |
| Teams and seasons | admissions.teams and admissions.seasons, each with generated IDs |
| Membership | admissions.memberships keyed by stable ID, one normalized email per season. Student email links to the existing verified MIU account once it signs in. |
| Schedule | admissions.batches, tasks and schedules link to team and season. Batch membership, exceptions and assignments refer to member IDs. |
| Attendance | admissions.attendance keyed by normalized email and Cairo date. Assignment, self and event sources coexist on one row. Approved corrections apply to the associated membership. |
| Coverage and events | admissions.coverage, events, corrections and notices refer to validated memberships and scopes. |
| Audit and imports | admissions.audit stores actor, time and prior/new values. Import previews expire and are tied to their uploader and membership revisions. |
| Service and queue configuration | serviceCatalog, roomNumbering and staffRooms extend existing settings. Existing reservations remain under tickets. |
| Visit and file state | Ticket properties hold scoped visit details, staff owner, essential visit and numbering history. admissions.fileRequests refers to the original ticket ID across transfers. |

An absent Admissions namespace means an empty workspace. A missing room configuration uses the current daily service-number sequence. The database locks the queue row across reads and writes for each mutation. Map keys and validated state transitions enforce uniqueness under that lock, including one attendance row per identity per date, one active file request per ticket and requirement, and one queue allocation per scope. Relational secondary indexes apply to existing account and session tables. The aggregate model does not provide indexed query access to individual operational entities.

Back up the database before rollout and keep ticket history with the application version that understands it. Reverting code can read old-shaped fields, but prior code cannot safely operate after multiple active staff calls, new service creation, or configured room numbering. For rollback after those features are in use, pause writes, inspect active queues and use a tested recovery plan with the database owner. A full backup restore also reverts changes after the snapshot.
