import { randomUUID } from 'node:crypto';
import { stdin } from 'node:process';
import { hashPassword, roles } from '../server/auth.js';
import { createStore, databaseSettings } from '../server/store.js';

const [role, identifier, ...name] = process.argv.slice(2);
const displayName = name.join(' ').trim();
const universityAccount = role !== 'applicant';
if (process.env.APP_MODE !== 'local' || !roles.includes(role) ||
  !identifier || identifier.length > 190 || !displayName || displayName.length > 120 ||
  (universityAccount && !/^[^@\s]+@miuegypt\.edu\.eg$/i.test(identifier))) {
  throw new Error('Use APP_MODE=local and provide role, applicant username or university email, and display name.');
}
let password = '';
if (!universityAccount) {
  stdin.setEncoding('utf8');
  for await (const part of stdin) {
    password += part;
    if (password.length > 202) throw new Error('Password exceeds 200 characters.');
  }
  password = password.replace(/\r?\n$/, '');
}
if (!universityAccount && (password.length < 12 || password.length > 200)) throw new Error('Pass a 12–200 character password on stdin.');
const { pool } = await createStore('local', databaseSettings(process.env));
try {
  await pool.execute('INSERT INTO queue_accounts (id, username, email, display_name, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
    [randomUUID(), universityAccount ? null : identifier, universityAccount ? identifier.toLowerCase() : null, displayName, universityAccount ? null : hashPassword(password), role]);
  console.log('Account created.');
} finally { await pool.end(); }
