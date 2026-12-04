# Deployment and rollout

Follow the existing environment and hosting instructions in README.md. Keep credentials local or in the configured host secrets manager. Build and test from a vetted checkout before deploying. Use a non-production database and university test identities during verification.

1. Back up queue state, accounts and sessions according to the university's retention policy. Verify restore on a staging database.
2. Run npm test and npm run build. Run the Playwright check in TESTING_REPORT.md and verify the available SQL adapter against a disposable database.
3. Provision Admissions Office accounts using the existing Admin account tools. Set seasons, team rosters and Leaders/Assistants in Admissions. Confirm the roster against existing MIU identities.
4. Configure room numbering only after receiving the approved ranges and resets. Validate a destination transfer and collision scenario in staging. A room without a saved rule continues to use the existing allocator.
5. Set service availability, authorized rooms and official online URLs from MIU-approved policy. Confirm task mappings and the operational-day reset.
6. Verify published morning assignments and room access with test staff. At the approved cutover, convert or disable legacy operational accounts, then enable assignment-only access in the Admin Admissions settings.
7. Verify scoped push with real opted-in test accounts when the organization provides a staging OneSignal configuration. Observe polling, report generation and SQL lock duration under realistic load.
8. If rollback is necessary, pause writes and follow DATABASE_SCHEMA.md. Coordinate rollback with the database owner after new queue states or numbering enter use.

No deployment, production migration, production settings change or assignment-only cutover was executed during repository development.

## Azure SQL to Neon

Create a fresh Neon PostgreSQL database and store its TLS connection string in `DATABASE_URL` in the local environment or the host secrets manager. The database should be in the same region as the production API where practical.

Keep the Azure SQL settings available for migration. Stop writes from every application instance before running `node --env-file=.env scripts/migrate-azure-to-neon.js`. The script reads Azure and copies the queue snapshot and accounts in one Neon transaction. It refuses a destination that already contains application data. Sessions are excluded, so users sign in again.

Set `DATABASE_PROVIDER=neon`, restart the application, and verify Google and applicant sign-in, booking and queue operations, and Admissions. Retain the Azure backup through verification. If Neon already has new writes, reconcile them before any rollback.
