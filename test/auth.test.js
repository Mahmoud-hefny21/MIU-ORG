import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OAuth2Client } from 'google-auth-library';
import { createAuth, hashPassword } from '../server/auth.js';

function database(accounts = []) {
  const rows = [...accounts];
  return {
    rows,
    pool: {
      async execute(statement, values) {
        if (statement.startsWith('SELECT * FROM queue_accounts WHERE LOWER(email)')) {
          return [[rows.find(user => user.email === values[0])].filter(Boolean)];
        }
        if (statement.startsWith('SELECT * FROM queue_accounts WHERE LOWER(username)')) {
          return [rows.filter(user => user.username?.toLowerCase() === values[0].toLowerCase())];
        }
        if (statement.startsWith('INSERT INTO queue_accounts')) {
          const [id, email, display_name, role, google_subject] = values;
          rows.push({ id, email, display_name, role, google_subject, password_hash: null });
          return [{ affectedRows: 1 }];
        }
        if (statement.startsWith('UPDATE queue_accounts SET google_subject')) {
          const [google_subject, id, role] = values;
          const user = rows.find(account => account.id === id && account.role === role);
          if (user) user.google_subject = google_subject;
          return [{ affectedRows: user ? 1 : 0 }];
        }
        throw new Error('Unexpected account query.');
      },
    },
  };
}

test('verified MIU Google sign-in creates a student account', async t => {
  const claims = {
    email: 'new.student@miuegypt.edu.eg',
    email_verified: true,
    hd: 'miuegypt.edu.eg',
    name: 'New Student',
    sub: 'google-subject',
  };
  t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => claims }));
  const { pool, rows } = database();
  const auth = createAuth({ pool, googleClientId: 'test-client-id' });

  const user = await auth.google('verified-test-token');

  assert.equal(user.role, 'student');
  assert.equal(rows[0].role, 'student');
  assert.equal(rows[0].google_subject, claims.sub);
});

test('username and password sign-in accepts applicants but rejects university accounts', async () => {
  const password = 'a-secure-applicant-password';
  const { pool } = database([
    { id: 'applicant', username: 'applicant01', role: 'applicant', password_hash: hashPassword(password) },
    { id: 'student', username: 'student01', role: 'student', password_hash: hashPassword(password) },
  ]);
  const auth = createAuth({ pool });

  assert.equal((await auth.password('applicant01', password)).role, 'applicant');
  await assert.rejects(auth.password('student01', password), { status: 401 });
});
