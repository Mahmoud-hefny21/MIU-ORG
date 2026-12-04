import sql from 'mssql';
import { createPostgresStore } from '../server/postgres.js';
import { databaseSettings } from '../server/store.js';

let azure;
let neon;
try {
  const { postgresUrl } = databaseSettings({ ...process.env, DATABASE_PROVIDER: 'neon' });
  const { sqlServer } = databaseSettings({ ...process.env, DATABASE_PROVIDER: 'azure-sql' });
  azure = await new sql.ConnectionPool(sqlServer).connect();
  const source = (await azure.request().query(`
    SELECT
      (SELECT payload FROM dbo.queue_state WHERE id = 1) AS payload,
      (SELECT id, username, email, google_subject, display_name, password_hash, role
       FROM dbo.queue_accounts FOR JSON PATH, INCLUDE_NULL_VALUES) AS accounts
  `)).recordset[0];
  const snapshot = JSON.parse(source.payload);
  if (!Array.isArray(snapshot.tickets)) throw new Error('Source queue snapshot is missing or invalid.');
  const accounts = JSON.parse(source.accounts || '[]');
  neon = await createPostgresStore(postgresUrl);
  await neon.importSnapshot(snapshot, accounts);
  console.log('Copied %d accounts and %d tickets. Sign in again after switching databases.', accounts.length, snapshot.tickets.length);
} catch (error) {
  console.error('Migration failed:', error.code ?? error.name);
  process.exitCode = 1;
} finally {
  await Promise.all([azure?.close(), neon?.pool.end()]);
}
