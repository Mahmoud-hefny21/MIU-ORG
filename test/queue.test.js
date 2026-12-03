import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/index.js';
import { hashPassword, roles } from '../server/auth.js';
import { availability, cairoNow, initialState, queueStatus, reserve, updateSettings } from '../server/queue.js';

test('Cairo date, operating hours and independent queue positions', () => {
  const now = cairoNow(new Date('2026-12-01T22:15:00Z'));
  assert.deepEqual(now, { day: '2026-12-02', minute: 15 });
  const state = initialState();
  assert.equal(availability(state, 'registrar', now).length, 13);
  assert.equal(availability(state, 'registrar', now).at(-1).end, '15:00');
  const user = { id: 'applicant', role: 'applicant', display_name: 'Test' };
  const reserveInput = { requestId: randomUUID(), day: now.day, start: '08:30', education: 'Egyptian Thanaweya Amma' };
  assert.equal(reserve(state, user, 'registrar', reserveInput, now).room, 'Room OOB');
  assert.equal(reserve(state, user, 'finance', reserveInput, now).label, 'F001');
  assert.equal(queueStatus(state, 'finance', now.day).peopleAhead, 0);
  assert.throws(() => updateSettings(state, 'registrar', { start: '09:00', end: '15:00', capacity: 8 }, now), /existing reservations/);
});

test('tomorrow can be booked after closing and uses its own capacity and numbering', () => {
  const state = initialState();
  const clock = { day: '2026-12-31', minute: 16 * 60 };
  const user = { id: 'applicant', role: 'applicant', display_name: 'Test' };
  const input = { requestId: randomUUID(), day: '2027-01-01', start: '08:30' };
  updateSettings(state, 'finance', { start: '08:30', end: '15:00', capacity: 1 }, clock);
  assert.throws(() => reserve(state, user, 'finance', { ...input, day: clock.day }, clock), /no longer available/);
  assert.throws(() => reserve(state, user, 'finance', { ...input, day: '2027-01-02' }, clock), /today or tomorrow/);
  const ticket = reserve(state, user, 'finance', input, clock);
  assert.equal(ticket.day, input.day);
  assert.equal(ticket.label, 'F001');
  assert.equal(reserve(state, user, 'finance', input, clock).id, ticket.id);
  assert.throws(() => reserve(state, user, 'finance', { ...input, requestId: randomUUID() }, clock), /no longer available/);
  assert.throws(() => updateSettings(state, 'finance', { start: '09:00', end: '15:00', capacity: 1 }, clock), /existing reservations/);
});

test('HTTP flow covers authenticated booking, QR, handoff and authorized progression', async () => {
  const state = initialState();
  const password = 'test-account-password';
  const hash = hashPassword(password);
  const accounts = roles.map(role => ({ id: role, username: role, display_name: role, role, password_hash: hash }));
  const store = { pool: null, read: async () => structuredClone(state), change: async mutate => mutate(state) };
  const server = (await createApp({}, { store, accounts, clock: () => ({ ...cairoNow(), minute: 480 }) })).listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const request = (path, method = 'GET', cookie, data, origin = 'http://localhost:5173') => fetch(base + path, {
    method,
    headers: { ...(cookie && { cookie }), ...(method !== 'GET' && { origin, 'content-type': 'application/json' }) },
    body: method !== 'GET' ? JSON.stringify(data || {}) : undefined,
  });
  async function login(role) {
    const response = await request('/session/password', 'POST', null, { username: role, password });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  try {
    assert.equal((await request('/services')).status, 401);
    assert.equal((await request('/session/logout', 'POST', null, {}, 'https://untrusted.invalid')).status, 403);
    const applicant = await login('applicant');
    const student = await login('student');
    const usher = await login('outside');
    const inside = await login('inside');
    const room007 = await login('inside_007');
    const roomOob = await login('inside_oob');
    const registrarStaff = await login('registrar');
    const operator = await login('operator');
    const advisingStaff = await login('advising_staff');
    const financeStaff = await login('finance_staff');
    const admin = await login('admin');
    assert.equal((await request('/admin/accounts', 'GET', applicant)).status, 403);
    assert.equal((await request('/admin/overview', 'GET', operator)).status, 403);
    for (const [cookie, service] of [[registrarStaff, 'registrar'], [advisingStaff, 'advising'], [financeStaff, 'finance']]) {
      const operations = await (await request('/operations', 'GET', cookie)).json();
      assert.deepEqual(operations.queues.map(queue => queue.key), [service]);
      const other = service === 'registrar' ? 'advising' : 'registrar';
      assert.equal((await request('/operations/queues/' + other + '/next', 'POST', cookie, { currentId: null })).status, 403);
    }
    const staffEmail = { name: 'Room usher', identifier: 'usher@miuegypt.edu.eg', role: 'inside_oob' };
    assert.equal((await request('/admin/accounts', 'POST', admin, { ...staffEmail, identifier: 'usher@example.com' })).status, 400);
    const created = await request('/admin/accounts', 'POST', admin, staffEmail);
    assert.equal(created.status, 201);
    const account = await created.json();
    assert.equal(account.role, 'inside_oob');
    assert.equal(Object.hasOwn(account, 'password_hash'), false);
    assert.equal((await request('/admin/accounts/' + account.id + '/role', 'PUT', admin, { role: 'inside_007' })).status, 200);
    const key = '/services/registrar';
    assert.equal((await request(key, 'GET', student)).status, 403);
    assert.deepEqual((await (await request('/services', 'GET', student)).json()).map(item => item.id), ['advising']);
    const settings = '/operations/queues/registrar/settings';
    assert.equal((await request(settings, 'PUT', admin, { start: '08:30', end: '15:00', capacity: 1 })).status, 200);
    const service = await (await request(key, 'GET', applicant)).json();
    const data = { day: service.day, start: service.slots[0].start, education: 'British', requestId: randomUUID() };
    const reservePath = key + '/reservations';
    const bookings = await Promise.all([
      request(reservePath, 'POST', applicant, data),
      request(reservePath, 'POST', applicant, { ...data, requestId: randomUUID() }),
    ]);
    assert.deepEqual(bookings.map(response => response.status).sort(), [201, 409]);
    const successful = bookings.findIndex(response => response.status === 201);
    const [ticket] = await (await request('/tickets', 'GET', applicant)).json();
    if (successful === 0) {
      const retry = await request(reservePath, 'POST', applicant, data);
      assert.deepEqual(await retry.json(), { id: ticket.id });
    }
    assert.equal(ticket.room, 'Room 007');
    const qr = '/tickets/' + ticket.id + '/qr';
    assert.equal((await request(qr, 'GET', student)).status, 404);
    assert.equal((await request(qr, 'GET', applicant)).headers.get('content-type'), 'image/png');
    const verify = { code: ticket.token, note: 'Test arrival' };
    assert.equal((await request('/operations/check-in', 'POST', applicant, verify)).status, 403);
    assert.equal((await request('/operations/check-in', 'POST', usher, verify)).status, 200);
    const handoffs = await (await request('/operations', 'GET', inside)).json();
    assert.equal(handoffs.handoffs[0].handoff, 'received');
    const handoffRoute = '/operations/handoff/' + ticket.id;
    assert.equal((await (await request('/operations', 'GET', room007)).json()).handoffs[0].id, ticket.id);
    assert.deepEqual((await (await request('/operations', 'GET', roomOob)).json()).handoffs, []);
    assert.equal((await request(handoffRoute, 'POST', roomOob, { status: 'preparing' })).status, 404);
    assert.equal((await request(handoffRoute, 'POST', room007, { status: 'preparing' })).status, 200);
    assert.equal((await request(handoffRoute, 'POST', inside, { status: 'ready' })).status, 200);
    assert.equal((await (await request('/operations', 'GET', registrarStaff)).json()).handoffs[0].handoff, 'ready');
    const next = '/operations/queues/registrar/next';
    assert.equal((await request(next, 'POST', admin, { currentId: null })).status, 403);
    assert.equal((await request(next, 'POST', operator, { currentId: null })).status, 200);
    assert.equal((await request(next, 'POST', operator, { currentId: null })).status, 409);
    assert.equal((await (await request('/tickets', 'GET', applicant)).json())[0].status, 'called');
    assert.equal((await request(next, 'POST', operator, { currentId: ticket.id })).status, 200);
    assert.equal((await (await request('/tickets', 'GET', applicant)).json())[0].status, 'completed');
    const overview = await (await request('/admin/overview', 'GET', admin)).json();
    assert.equal(overview.days[0].completed, 1);
    assert.equal(overview.days[0].rooms.find(room => room.room === 'Room 007').completed, 1);
    assert.equal(overview.accounts.inside_007, 2);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
