import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { requireCondition } from './queue.js';
import { miuIdFromLogin } from '../src/miu-id.js';

const google = new OAuth2Client();
const domain = 'miuegypt.edu.eg';
export const roles = ['applicant', 'student', 'registrar', 'advising_staff', 'finance_staff', 'admissions_office', 'admin'];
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
  };
}

const accountDetails = ({ id, username, email, display_name, role }) => ({ id, username, email, name: display_name, role });

export function createAuth({ pool, googleClientId: rawClientId, secure, accounts: fixtureAccounts = [] }) {
  // Env values pasted into Vercel often carry a trailing newline, which breaks the audience check.
  const googleClientId = typeof rawClientId === 'string' ? rawClientId.trim() : '';
  const sessions = new Map();
  const cookie = { httpOnly: true, secure, sameSite: 'lax', path: '/' };
  const sessionKey = req => /(?:^|;\s*)miu_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  async function invalidate(id) {
    if (pool) await pool.execute('DELETE FROM queue_sessions WHERE account_id = ?', [id]);
    for (const [key, session] of sessions) if (session.id === id) sessions.delete(key);
  }
  async function removeSession(key) {
    if (!key) return;
    if (pool) await pool.execute('DELETE FROM queue_sessions WHERE token_hash = ?', [tokenHash(key)]);
    else sessions.delete(key);
  }

  return {
    // Ushers are ordinary students whose tools come from daily tasks. Old permanent usher accounts become
    // students (MIU email) or are disabled (no email). Their old sessions stop matching and end.
    async retireLegacyUshers() {
      const legacy = ['outside', 'inside_007', 'inside_oob'];
      if (pool) {
        await pool.execute("UPDATE queue_accounts SET role = 'student' WHERE role IN ('outside', 'inside_007', 'inside_oob') AND email IS NOT NULL");
        await pool.execute("UPDATE queue_accounts SET role = 'disabled' WHERE role IN ('outside', 'inside_007', 'inside_oob')");
        return;
      }
      for (const account of fixtureAccounts) if (legacy.includes(account.role)) account.role = account.email ? 'student' : 'disabled';
    },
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
      requireCondition(!applicant || miuIdFromLogin({ username: identifier }),
        'Use first name + year + ID as the username, for example mahmoud2406700.');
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
    // The applicant's account for one admission portal applicant number, created on first use. It has no password:
    // the portal signs the applicant in. The colon keeps the username apart from typed usernames and MIU IDs.
    async portalAccount(applicantNumber, name) {
      const username = 'portal:' + applicantNumber.toLowerCase();
      const find = async () => pool
        ? (await pool.execute('SELECT * FROM queue_accounts WHERE username = ?', [username]))[0][0]
        : fixtureAccounts.find(item => item.username === username);
      const existing = await find();
      if (existing) return existing;
      const user = { id: randomUUID(), username, email: null, display_name: name, role: 'applicant', password_hash: null };
      if (!pool) {
        fixtureAccounts.push(user);
        return user;
      }
      try {
        await pool.execute('INSERT INTO queue_accounts (id, username, display_name, role) VALUES (?, ?, ?, ?)',
          [user.id, username, name, user.role]);
      } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
      }
      return find();
    },
    async applicant(id) {
      const rows = pool ? (await pool.execute('SELECT * FROM queue_accounts WHERE id = ?', [id]))[0]
        : fixtureAccounts.filter(item => item.id === id);
      requireCondition(rows[0]?.role === 'applicant', 'Applicant account not found.', 401);
      return rows[0];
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
        ? (await pool.execute('SELECT * FROM queue_accounts WHERE LOWER(username) = LOWER(?)', [username.trim()]))[0]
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
        requireCondition(false, 'Google sign-in could not be verified. Refresh the page and try again.', 401);
      }
      const email = typeof claims?.email === 'string' ? claims.email.toLowerCase() : '';
      requireCondition(claims?.email_verified === true && claims.hd === domain && miuEmail.test(email) &&
        email.length <= 190 && typeof claims.sub === 'string' && claims.sub.length > 0 && claims.sub.length <= 255,
        'Use your verified MIU university Google account.', 403);
      const byEmail = 'SELECT * FROM queue_accounts WHERE LOWER(email) = LOWER(?)';
      const bySubject = 'SELECT * FROM queue_accounts WHERE google_subject = ?';
      let [[user]] = await pool.execute(byEmail, [email]);
      if (!user) {
        // The same Google account may already be linked under an older address (renamed mailbox).
        [[user]] = await pool.execute(bySubject, [claims.sub]);
      }
      if (!user) {
        const name = (typeof claims.name === 'string' ? claims.name.trim() : '') || email.split('@')[0];
        try {
          await pool.execute('INSERT INTO queue_accounts (id, email, display_name, role, google_subject) VALUES (?, ?, ?, ?, ?)',
            [randomUUID(), email, name.slice(0, 120), 'student', claims.sub]);
        } catch (error) {
          if (error.code !== 'ER_DUP_ENTRY') throw error;
        }
        [[user]] = await pool.execute(byEmail, [email]);
        if (!user) [[user]] = await pool.execute(bySubject, [claims.sub]);
      }
      requireCondition(user, 'Google sign-in could not be completed. Try again.', 409);
      requireCondition(universityRoles.includes(user.role),
        'This university account has no Smart Queue access. Contact your administrator.', 403);
      requireCondition(!user.google_subject || user.google_subject === claims.sub,
        'This MIU email is linked to a different Google account. Ask an administrator to reset the link.', 403);
      const [result] = await pool.execute(
        'UPDATE queue_accounts SET google_subject = ? WHERE id = ? AND role = ? AND (google_subject IS NULL OR google_subject = ?)',
        [claims.sub, user.id, user.role, claims.sub],
      );
      requireCondition(result.affectedRows, 'Your account changed while signing in. Try again.', 409);
      return { ...user, google_subject: claims.sub };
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
        const [rows] = await pool.execute(`SELECT a.id, a.username, a.display_name, a.role, a.email, a.google_subject FROM queue_sessions s
          JOIN queue_accounts a ON a.id = s.account_id AND a.role = s.role
          WHERE s.token_hash = ? AND s.expires_at > ?`, [tokenHash(key), Date.now()]);
        return rows[0] || null;
      }
      const session = sessions.get(key);
      if (!session || session.expires <= Date.now()) {
        sessions.delete(key);
        return null;
      }
      const user = fixtureAccounts.find(item => item.id === session.id && item.role === session.role);
      if (!user) sessions.delete(key);
      return user || null;
    },
    async logout(req, res) {
      await removeSession(sessionKey(req));
      res.clearCookie('miu_session', cookie);
    },
  };
}
