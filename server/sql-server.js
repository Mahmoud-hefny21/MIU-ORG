import sql from 'mssql';
import { initialState } from './queue.js';

export async function createSqlServerStore(config) {
  const connection = await new sql.ConnectionPool(config).connect();
  const execute = async (statement, values = []) => {
    const request = connection.request();
    values.forEach((value, index) => request.input('p' + index, value));
    let parameter = 0;
    try {
      const result = await request.query(statement.replace(/\?/g, () => '@p' + parameter++));
      return [result.recordset ?? { affectedRows: result.rowsAffected[0] }];
    } catch (error) {
      if ([2601, 2627].includes(error.number)) error.code = 'ER_DUP_ENTRY';
      throw error;
    }
  };

  async function transaction(work) {
    const tx = connection.transaction();
    await tx.begin();
    try {
      const result = await work(tx);
      await tx.commit();
      return result;
    } catch (error) {
      await tx.rollback().catch(() => {});
      throw error;
    }
  }

  try {
    await transaction(tx => tx.request().input('initial', sql.NVarChar(sql.MAX), JSON.stringify(initialState())).query(`
      DECLARE @lock int;
      EXEC @lock = sp_getapplock @Resource = N'miu-smart-queue-schema', @LockMode = 'Exclusive', @LockTimeout = 15000;
      IF @lock < 0 THROW 50001, 'Could not acquire the schema initialization lock.', 1;
      IF OBJECT_ID(N'dbo.queue_state', 'U') IS NULL
        CREATE TABLE dbo.queue_state (id tinyint PRIMARY KEY, payload nvarchar(max) NOT NULL);
      IF NOT EXISTS (SELECT 1 FROM dbo.queue_state WHERE id = 1)
        INSERT INTO dbo.queue_state (id, payload) VALUES (1, @initial);
      IF OBJECT_ID(N'dbo.queue_accounts', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.queue_accounts (
          id char(36) PRIMARY KEY, username nvarchar(190) NULL, email nvarchar(190) NULL,
          google_subject nvarchar(255) NULL, display_name nvarchar(120) NOT NULL,
          password_hash nvarchar(255) NULL, role varchar(24) NOT NULL
        );
        CREATE UNIQUE INDEX queue_accounts_username ON dbo.queue_accounts(username) WHERE username IS NOT NULL;
        CREATE UNIQUE INDEX queue_accounts_email ON dbo.queue_accounts(email) WHERE email IS NOT NULL;
        CREATE UNIQUE INDEX queue_accounts_google_subject ON dbo.queue_accounts(google_subject) WHERE google_subject IS NOT NULL;
      END;
      IF OBJECT_ID(N'dbo.queue_sessions', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.queue_sessions (
          token_hash char(64) PRIMARY KEY, account_id char(36) NOT NULL, role varchar(24) NOT NULL, expires_at bigint NOT NULL
        );
        CREATE INDEX queue_sessions_account ON dbo.queue_sessions(account_id);
        CREATE INDEX queue_sessions_expiry ON dbo.queue_sessions(expires_at);
      END;
    `));
  } catch (error) {
    await connection.close();
    throw error;
  }

  return {
    pool: { execute, query: execute, end: () => connection.close() },
    read: async () => JSON.parse((await connection.request().query('SELECT payload FROM dbo.queue_state WHERE id = 1')).recordset[0].payload),
    change: mutate => transaction(async tx => {
      const { recordset } = await tx.request().query('SELECT payload FROM dbo.queue_state WITH (UPDLOCK, HOLDLOCK) WHERE id = 1');
      const state = JSON.parse(recordset[0].payload);
      const result = mutate(state);
      await tx.request().input('payload', sql.NVarChar(sql.MAX), JSON.stringify(state)).query('UPDATE dbo.queue_state SET payload = @payload WHERE id = 1');
      return result;
    }),
  };
}
