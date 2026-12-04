import pg from 'pg';
import { initialState } from './queue.js';

const schema = `
  CREATE TABLE IF NOT EXISTS queue_state (
    id smallint PRIMARY KEY,
    payload jsonb NOT NULL
  );
  CREATE TABLE IF NOT EXISTS queue_accounts (
    id varchar(36) PRIMARY KEY,
    username varchar(190),
    email varchar(190),
    google_subject varchar(255) UNIQUE,
    display_name varchar(120) NOT NULL,
    password_hash varchar(255),
    role varchar(24) NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS queue_accounts_username ON queue_accounts (lower(username));
  CREATE UNIQUE INDEX IF NOT EXISTS queue_accounts_email ON queue_accounts (lower(email));
  CREATE TABLE IF NOT EXISTS queue_sessions (
    token_hash char(64) PRIMARY KEY,
    account_id varchar(36) NOT NULL,
    role varchar(24) NOT NULL,
    expires_at bigint NOT NULL
  );
  CREATE INDEX IF NOT EXISTS queue_sessions_account ON queue_sessions (account_id);
  CREATE INDEX IF NOT EXISTS queue_sessions_expiry ON queue_sessions (expires_at);
`;

export async function createPostgresStore(connectionString) {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 15000 });
  pool.on('error', error => console.error('PostgreSQL idle connection:', error.code ?? error.name));

  async function transaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function execute(statement, values = []) {
    let parameter = 0;
    try {
      const { command, rows, rowCount } = await pool.query(
        statement.replace(/\?/g, () => '$' + ++parameter), values,
      );
      return [command === 'SELECT' ? rows : { affectedRows: rowCount }];
    } catch (error) {
      if (error.code === '23505') error.code = 'ER_DUP_ENTRY';
      throw error;
    }
  }

  try {
    await transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(26361173)');
      await client.query(schema);
      await client.query('INSERT INTO queue_state (id, payload) VALUES (1, $1) ON CONFLICT (id) DO NOTHING', [initialState()]);
    });
  } catch (error) {
    await pool.end();
    throw error;
  }

  return {
    pool: { execute, query: execute, end: () => pool.end() },
    read: async () => (await pool.query('SELECT payload FROM queue_state WHERE id = 1')).rows[0].payload,
    change: mutate => transaction(async client => {
      const { rows: [{ payload }] } = await client.query('SELECT payload FROM queue_state WHERE id = 1 FOR UPDATE');
      const result = mutate(payload);
      await client.query('UPDATE queue_state SET payload = $1 WHERE id = 1', [payload]);
      return result;
    }),
    importSnapshot: (snapshot, accounts) => transaction(async client => {
      const { rows: [{ payload }] } = await client.query('SELECT payload FROM queue_state WHERE id = 1 FOR UPDATE');
      await client.query('LOCK TABLE queue_accounts, queue_sessions IN SHARE ROW EXCLUSIVE MODE');
      const { rows: [{ occupied }] } = await client.query(
        'SELECT EXISTS (SELECT 1 FROM queue_accounts) OR EXISTS (SELECT 1 FROM queue_sessions) AS occupied',
      );
      const { rows: [{ pristine }] } = await client.query('SELECT $1::jsonb = $2::jsonb AS pristine', [payload, initialState()]);
      if (occupied || !pristine) throw new Error('The Neon destination must be an unused database.');
      for (const row of accounts) {
        await client.query(`INSERT INTO queue_accounts (id, username, email, google_subject, display_name, password_hash, role)
          VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [row.id.trimEnd(), row.username, row.email, row.google_subject, row.display_name, row.password_hash, row.role]);
      }
      await client.query('UPDATE queue_state SET payload = $1 WHERE id = 1', [snapshot]);
    }),
  };
}
