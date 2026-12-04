import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { requireCondition } from './queue.js';

const google = new OAuth2Client();
const domain = 'miuegypt.edu.eg';
export const roles = ['applicant', 'student', 'outside', 'inside_007', 'inside_oob', 'registrar', 'advising_staff', 'finance_staff', 'admin'];
const universityRoles = roles.filter(role => role !== 'applicant');
const miuEmail = /^[^@\s]+@miuegypt\.edu\.eg$/i;
const placeholder = '00'.repeat(16) + ':' + '00'.repeat(64);
const sessionAge = 8 * 60 * 60_000;
const tokenHash = token => createHash('sha256').update(token).digest('hex');

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}

export function publicUser(user) {
  return {
    id: user.id, name: user.display_name, role: user.role,
    ...(user.canTestRoles && { canTestRoles: true, testRole: user.testRole }),
  };
}

const accountDetails = ({ id, username, email, display_name, role }) => ({ id, username, email, name: display_name, role });

export function createAuth({ pool, googleClientId, secure, accounts: fixtureAccounts = [], localTestEmail }) {
  const sessions = new Map();
  const localTestRoles = new Map();
  const cookie = { httpOnly: true, secure, sameSite: 'lax', path: '/' };
  const sessionKey = req => /(?:^|;\s*)miu_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  async function invalidate(id) {
    if (pool) await pool.execute('DELETE FROM queue_sessions WHERE account_id = ?', [id]);
    for (const [key, session] of sessions) if (session.id === id) sessions.delete(key);
  }
  async function removeSession(key) {
    if (!key) return;
    localTestRoles.delete(key);
    if (pool) await pool.execute('DELETE FROM queue_sessions WHERE token_hash = ?', [tokenHash(key)]);
    else sessions.delete(key);
  }

  function sessionUser(req, user, key) {
    const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if (!localTestEmail || !loopback || !['localhost', '127.0.0.1'].includes(req.hostname) ||
      user?.role !== 'admin' || user.email?.toLowerCase() !== localTestEmail || !user.google_subject) return user;
    const test = localTestRoles.get(key);
    const testRole = test && test.expires > Date.now() ? test.role : null;
    if (test && !testRole) localTestRoles.delete(key);
    return { ...user, role: testRole || user.role, canTestRoles: true, testRole };
  }

  return {
    async accounts() {
      const rows = pool ? (await pool.query('SELECT * FROM queue_accounts ORDER BY display_name'))[0] : fixtureAccounts;
      return rows.map(accountDetails);
    },
    async createAccount(input) {
      const { role, password } = input;
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const identifier = typeof input.identifier === 'string' ? input.identifier.trim() : '';
      requireCondition(roles.includes(role) && name.length > 0 && name.length <= 120 && identifier.length <= 190, 'Enter a valid name, role and account identifier.');
      const applicant = role === 'applicant';
      requireCondition(applicant ? /^[A-Za-z0-9._-]+$/.test(identifier) && typeof password === 'string' && password.length >= 12 && password.length <= 200
        : miuEmail.test(identifier), applicant ? 'Provide a username and a 12–200 character password.' : 'Provide an @miuegypt.edu.eg email address.');
      const user = { id: randomUUID(), username: applicant ? identifier : null, email: applicant ? null : identifier.toLowerCase(),
        display_name: name, role, password_hash: applicant ? hashPassword(password) : null };
      try {
        if (pool) await pool.execute('INSERT INTO queue_accounts (id, username, email, display_name, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
          [user.id, user.username, user.email, user.display_name, user.password_hash, user.role]);
        else {
          requireCondition(!fixtureAccounts.some(item => (user.username && item.username?.toLowerCase() === user.username.toLowerCase()) || (user.email && item.email === user.email)), 'This account already exists.', 409);
          fixtureAccounts.push(user);
        }
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') requireCondition(false, 'This account already exists.', 409);
        throw error;
      }
      return accountDetails(user);
    },
    async setUniversityRole(id, role) {
      requireCondition(universityRoles.includes(role) || role === 'disabled', 'Select a valid university role.');
      if (pool) {
        const [result] = await pool.execute("UPDATE queue_accounts SET role = ? WHERE id = ? AND email IS NOT NULL AND role NOT IN ('applicant', 'admin')", [role, id]);
        requireCondition(result.affectedRows, 'Only non-admin university accounts can be changed here.', 409);
      } else {
        const user = fixtureAccounts.find(item => item.id === id && item.email && item.role !== 'admin');
        requireCondition(user, 'Only non-admin university accounts can be changed here.', 409);
        user.role = role;
      }
      await invalidate(id);
    },
    async resetApplicantPassword(id, password) {
      requireCondition(typeof password === 'string' && password.length >= 12 && password.length <= 200, 'Enter a 12–200 character password.');
      const hash = hashPassword(password);
      if (pool) {
        const [result] = await pool.execute('UPDATE queue_accounts SET password_hash = ? WHERE id = ? AND role = ?', [hash, id, 'applicant']);
        requireCondition(result.affectedRows, 'Applicant account not found.', 404);
      } else {
        const user = fixtureAccounts.find(item => item.id === id && item.role === 'applicant');
        requireCondition(user, 'Applicant account not found.', 404);
        user.password_hash = hash;
      }
      await invalidate(id);
    },
    async password(username, password) {
      requireCondition(typeof username === 'string' && username.length <= 190 &&
        typeof password === 'string' && password.length <= 200, 'Invalid credentials.', 401);
      const rows = pool
        ? (await pool.execute('SELECT * FROM queue_accounts WHERE username = ?', [username.trim()]))[0]
        : fixtureAccounts.filter(user => user.username === username.trim());
      const user = rows[0];
      const [salt, expected] = (user?.password_hash || placeholder).split(':');
      const actual = scryptSync(password, salt, 64);
      requireCondition(timingSafeEqual(actual, Buffer.from(expected, 'hex')) && user?.password_hash &&
        roles.includes(user.role) && (!pool || user.role === 'applicant'), 'Invalid credentials.', 401);
      return user;
    },
    async google(credential) {
      requireCondition(pool && googleClientId, 'Google sign-in is unavailable in this mode.', 503);
      requireCondition(typeof credential === 'string' && credential.length < 8000, 'Invalid Google credential.', 401);
      let claims;
      try {
        claims = (await google.verifyIdToken({ idToken: credential, audience: googleClientId })).getPayload();
      } catch {
        requireCondition(false, 'Google sign-in could not be verified.', 401);
      }
      const email = typeof claims?.email === 'string' ? claims.email.toLowerCase() : '';
      requireCondition(claims?.email_verified === true && claims.hd === domain && miuEmail.test(email) &&
        email.length <= 190 && typeof claims.sub === 'string' && claims.sub.length > 0 && claims.sub.length <= 255,
        'Use your verified MIU university Google account.', 403);
      const query = 'SELECT * FROM queue_accounts WHERE email = ?';
      let [[user]] = await pool.execute(query, [email]);
      if (!user) {
        const name = (typeof claims.name === 'string' ? claims.name.trim() : '') || email.split('@')[0];
        try {
          await pool.execute('INSERT INTO queue_accounts (id, email, display_name, role, google_subject) VALUES (?, ?, ?, ?, ?)',
            [randomUUID(), email, name.slice(0, 120), 'student', claims.sub]);
        } catch (error) {
          if (error.code !== 'ER_DUP_ENTRY') throw error;
        }
        [[user]] = await pool.execute(query, [email]);
      }
      requireCondition(user && universityRoles.includes(user.role) && (!user.google_subject || user.google_subject === claims.sub),
        'This university account has no Smart Queue access. Contact your administrator.', 403);
      const [result] = await pool.execute(
        'UPDATE queue_accounts SET google_subject = ? WHERE id = ? AND role = ? AND (google_subject IS NULL OR google_subject = ?)',
        [claims.sub, user.id, user.role, claims.sub],
      );
      requireCondition(result.affectedRows, 'Google account no longer matches this invitation.', 403);
      return user;
    },
    async session(req, res, user) {
      await removeSession(sessionKey(req));
      const now = Date.now();
      const key = randomBytes(32).toString('hex');
      if (pool) {
        await pool.execute('DELETE FROM queue_sessions WHERE expires_at <= ?', [now]);
        await pool.execute('INSERT INTO queue_sessions (token_hash, account_id, role, expires_at) VALUES (?, ?, ?, ?)',
          [tokenHash(key), user.id, user.role, now + sessionAge]);
      } else {
        for (const [storedKey, session] of sessions) if (session.expires <= now) sessions.delete(storedKey);
        sessions.set(key, { id: user.id, role: user.role, expires: now + sessionAge });
      }
      res.cookie('miu_session', key, { ...cookie, maxAge: sessionAge });
      return publicUser(user);
    },
    async read(req) {
      const key = sessionKey(req);
      if (!key) return null;
      if (pool) {
        const [rows] = await pool.execute(`SELECT a.id, a.display_name, a.role, a.email, a.google_subject FROM queue_sessions s
          JOIN queue_accounts a ON a.id = s.account_id AND a.role = s.role
          WHERE s.token_hash = ? AND s.expires_at > ?`, [tokenHash(key), Date.now()]);
        return sessionUser(req, rows[0] || null, key);
      }
      const session = sessions.get(key);
      if (!session || session.expires <= Date.now()) {
        sessions.delete(key);
        return null;
      }
      const user = fixtureAccounts.find(item => item.id === session.id && item.role === session.role);
      if (!user) sessions.delete(key);
      return sessionUser(req, user || null, key);
    },
    async switchTestRole(req, role) {
      const user = await this.read(req);
      requireCondition(user?.canTestRoles, 'Local role testing is unavailable for this account.', 403);
      requireCondition(role === null || roles.includes(role), 'Select a valid test role.');
      const key = sessionKey(req);
      for (const [token, test] of localTestRoles) if (test.expires <= Date.now()) localTestRoles.delete(token);
      if (role === null) localTestRoles.delete(key);
      else localTestRoles.set(key, { role, expires: Date.now() + sessionAge });
      return publicUser({ ...user, role: role || 'admin', testRole: role });
    },
    async logout(req, res) {
      await removeSession(sessionKey(req));
      res.clearCookie('miu_session', cookie);
    },
  };
}
