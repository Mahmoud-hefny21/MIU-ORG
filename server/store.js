import mysql from 'mysql2/promise';
import { initialState } from './queue.js';
import { readFile } from 'node:fs/promises';

export function databaseSettings(env) {
  const provider = env.DATABASE_PROVIDER || 'local';
  if (provider === 'neon') {
    const postgresUrl = env.DATABASE_URL?.trim();
    if (!postgresUrl || !/^postgres(?:ql)?:\/\//.test(postgresUrl)) {
      throw new Error('Set DATABASE_URL to the Neon PostgreSQL connection string.');
    }
    return { postgresUrl };
  }
  if (['azure-sql', 'sqlserver'].includes(provider)) {
    const azure = provider === 'azure-sql';
    const prefix = azure ? 'AZURE_SQL_' : 'SQLSERVER_';
    const server = env[prefix + 'HOST'];
    const database = env[prefix + 'DATABASE'];
    const user = env[prefix + 'USER'];
    const password = env[prefix + 'PASSWORD'];
    const port = Number(env[prefix + 'PORT'] || 1433);
    if (!server || !database || !user || !password) throw new Error(`Fill in the ${prefix} connection settings.`);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Check ${prefix}PORT.`);
    return { sqlServer: { server, database, user, password, port, connectionTimeout: 30000, options: {
      encrypt: azure || env.SQLSERVER_ENCRYPT !== 'false',
      trustServerCertificate: !azure && env.SQLSERVER_TRUST_SERVER_CERTIFICATE === 'true',
    } } };
  }
  if (env.MYSQL_URL) return { mysqlUrl: env.MYSQL_URL, sslCa: env.MYSQL_SSL_CA };

  if (!['local', 'azure'].includes(provider)) throw new Error('Set DATABASE_PROVIDER to local or azure.');
  const prefix = provider === 'azure' ? 'AZURE_MYSQL_' : 'MYSQL_';
  const { host, port, database, user, password } = Object.fromEntries(
    ['host', 'port', 'database', 'user', 'password'].map(key => [key, env[prefix + key.toUpperCase()]]),
  );
  if (!host || !database || !user || !password) throw new Error(`Fill in the ${prefix} connection settings.`);
  const url = new URL('mysql://localhost');
  url.hostname = host;
  const mysqlPort = port || '3306';
  if (url.hostname.toLowerCase() !== host.toLowerCase() || !/^\d+$/.test(mysqlPort) || Number(mysqlPort) < 1 || Number(mysqlPort) > 65535) {
    throw new Error(`Check ${prefix}HOST and ${prefix}PORT.`);
  }
  url.port = mysqlPort;
  url.pathname = '/' + encodeURIComponent(database);
  url.username = encodeURIComponent(user);
  url.password = encodeURIComponent(password);
  const sslCa = provider === 'azure' ? env.AZURE_MYSQL_SSL_CA || env.MYSQL_SSL_CA : env.MYSQL_SSL_CA;
  if (provider === 'azure' && !sslCa) throw new Error('Set AZURE_MYSQL_SSL_CA to the trusted CA certificate path.');
  return { mysqlUrl: url.href, sslCa };
}

export async function createStore(mode, { mysqlUrl, sslCa, sqlServer, postgresUrl } = {}) {
  if (mode !== 'local') throw new Error('Set APP_MODE=local.');
  if (postgresUrl) return (await import('./postgres.js')).createPostgresStore(postgresUrl);
  if (sqlServer) return (await import('./sql-server.js')).createSqlServerStore(sqlServer);
  if (!mysqlUrl) throw new Error('Configure a database connection.');
  const pool = mysql.createPool(sslCa ? { uri: mysqlUrl, ssl: { ca: await readFile(sslCa, 'utf8'), rejectUnauthorized: true, verifyIdentity: true } } : mysqlUrl);
  try {
    const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
    for (const statement of schema.split(';').map(sql => sql.trim()).filter(Boolean)) await pool.query(statement);
    await pool.execute('INSERT IGNORE INTO queue_state (id, payload) VALUES (1, ?)', [JSON.stringify(initialState())]);
  } catch (error) {
    await pool.end();
    throw error;
  }

  function unpack(rows) {
    const value = rows[0].payload;
    return typeof value === 'string' ? JSON.parse(value) : value;
  }

  return {
    pool,
    read: async () => unpack((await pool.query('SELECT payload FROM queue_state WHERE id = 1'))[0]),
    change: async mutate => {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const state = unpack((await connection.query('SELECT payload FROM queue_state WHERE id = 1 FOR UPDATE'))[0]);
        const result = mutate(state);
        await connection.execute('UPDATE queue_state SET payload = ? WHERE id = 1', [JSON.stringify(state)]);
        await connection.commit();
        return result;
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },
  };
}
