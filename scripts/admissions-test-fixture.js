import { createApp } from '../server/index.js';
import { hashPassword } from '../server/auth.js';
import { initialState } from '../server/queue.js';
import { createServer } from 'node:http';

export const fixtureDay = '2026-07-12';
export const fixturePassword = 'fixture-only-admissions-password';
export const fixtureClock = () => ({ day: fixtureDay, minute: 8 * 60 + 25 });

export async function admissionsFixture(port = 0, { clock = fixtureClock, env = {} } = {}) {
  let current = initialState();
  let pending = Promise.resolve();
  const store = {
    read: async () => structuredClone(current),
    change(mutate) {
      const transaction = pending.then(() => {
        const updated = structuredClone(current);
        const result = mutate(updated);
        current = updated;
        return structuredClone(result);
      });
      pending = transaction.catch(() => {});
      return transaction;
    },
  };
  const roles = {
    admin: 'admin', office: 'admissions_office', leader: 'student', assistant: 'student',
    outside: 'student', inside: 'student', oob: 'student', stranger: 'student',
    legacy: 'outside', first: 'registrar', second: 'registrar', applicant: 'applicant',
    advising: 'advising_staff', finance: 'finance_staff',
  };
  const hash = hashPassword(fixturePassword);
  const accounts = Object.entries(roles).map(([id, role]) => ({
    id, username: id, display_name: 'Fixture ' + id, role, password_hash: hash,
    ...(role !== 'applicant' && { email: id + '@miuegypt.edu.eg', google_subject: 'fixture-' + id }),
  }));
  const origin = 'http://localhost:5173';
  const listener = createServer();
  const server = await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(port, '127.0.0.1', () => resolve(listener));
  });
  const url = 'http://127.0.0.1:' + server.address().port;
  const app = await createApp({ PORT: String(server.address().port), APP_ORIGINS: origin + ',' + url, PUBLIC_URL: url, ...env }, { store, accounts, clock });
  server.on('request', app);
  function request(path, { cookie, body, method = body ? 'POST' : 'GET' } = {}) {
    return fetch(url + '/api' + path, {
      method, headers: { ...(cookie && { cookie }), ...(body && { origin, 'content-type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
  }
  async function login(username) {
    const response = await request('/session/password', { body: { username, password: fixturePassword } });
    if (!response.ok) throw new Error('Fixture login returned ' + response.status);
    return response.headers.get('set-cookie').split(';')[0];
  }
  return { url, store, request, login, close: () => new Promise(resolve => server.close(resolve)) };
}
