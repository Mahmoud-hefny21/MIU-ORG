import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PNG } from 'pngjs';
import { createApp } from '../server/index.js';
import { hashPassword, roles } from '../server/auth.js';
import { renderTicketQr, tokenToCodeHex } from '../server/qr.js';
import { decodeMiuCircleCode } from '../src/circle-decoder.js';
import { availability, cairoNow, callNext, checkIn, initialState, queueStatus, reserve, setStaffDuty, updateSettings } from '../server/queue.js';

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
  assert.throws(() => reserve(state, user, 'finance', { ...input, day: '2027-01-03' }, clock), /up to 2 days ahead/);
  const dayAfter = reserve(state, user, 'finance', { ...input, requestId: randomUUID(), day: '2027-01-02' }, clock);
  assert.equal(dayAfter.day, '2027-01-02');
  assert.equal(dayAfter.label, 'F001');
  const ticket = reserve(state, user, 'finance', input, clock);
  assert.equal(ticket.day, input.day);
  assert.equal(ticket.label, 'F001');
  assert.equal(reserve(state, user, 'finance', input, clock).id, ticket.id);
  assert.throws(() => reserve(state, user, 'finance', { ...input, requestId: randomUUID() }, clock), /no longer available/);
  assert.throws(() => updateSettings(state, 'finance', { start: '09:00', end: '15:00', capacity: 1 }, clock), /existing reservations/);
});

test('reservation validation still applies when an old ticket has no request ID', () => {
  const state = initialState();
  const clock = { day: '2026-12-04', minute: 0 };
  const user = { id: 'applicant', role: 'applicant', display_name: 'Test' };
  state.tickets.push({ accountId: user.id, service: 'registrar', day: clock.day });
  const input = { day: clock.day, start: '08:30', education: 'British' };
  assert.throws(() => reserve(state, user, 'registrar', input, clock), /Invalid reservation request/);
  assert.throws(() => reserve(state, user, 'registrar', {
    ...input, requestId: randomUUID(), education: ['British'],
  }, clock), /Select your educational system/);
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
    const malformed = await fetch(base + '/session/password', {
      method: 'POST',
      headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body: '{"username":',
    });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await malformed.json(), { error: 'Send a valid JSON request.' });
    assert.equal((await request('/services')).status, 401);
    assert.equal((await request('/session/logout', 'POST', null, {}, 'https://untrusted.invalid')).status, 403);
    const applicant = await login('applicant');
    const student = await login('student');
    const usher = await login('outside');
    const room007 = await login('inside_007');
    const roomOob = await login('inside_oob');
    const registrarStaff = await login('registrar');
    const advisingStaff = await login('advising_staff');
    const financeStaff = await login('finance_staff');
    const admin = await login('admin');
    assert.equal((await request('/admin/accounts', 'GET', applicant)).status, 403);
    assert.equal((await request('/admin/overview', 'GET', registrarStaff)).status, 403);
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
    assert.equal((await request('/operations/lookup', 'POST', applicant, { code: ticket.token })).status, 403);
    const lookupRes = await request('/operations/lookup', 'POST', usher, { code: ticket.token });
    assert.equal(lookupRes.status, 200);
    const lookedUp = await lookupRes.json();
    assert.equal(lookedUp.label, ticket.label);
    assert.equal(lookedUp.room, 'Room 007');
    assert.equal(lookedUp.education, 'British');
    assert.equal(lookedUp.status, 'booked');
    assert.equal((await request('/operations/lookup', 'POST', admin, { code: 'non-existent-qr' })).status, 404);
    const verify = { code: ticket.token, note: 'Test arrival' };
    assert.equal((await request('/operations/check-in', 'POST', applicant, verify)).status, 403);
    assert.equal((await request('/operations/check-in', 'POST', usher, verify)).status, 200);
    const handoffs = await (await request('/operations', 'GET', room007)).json();
    assert.equal(handoffs.handoffs[0].handoff, 'received');
    const handoffRoute = '/operations/handoff/' + ticket.id;
    assert.equal((await (await request('/operations', 'GET', room007)).json()).handoffs[0].id, ticket.id);
    assert.deepEqual((await (await request('/operations', 'GET', roomOob)).json()).handoffs, []);
    assert.equal((await request(handoffRoute, 'POST', roomOob, { status: 'preparing' })).status, 404);
    assert.equal((await request(handoffRoute, 'POST', room007, { status: 'preparing' })).status, 200);
    assert.equal((await request(handoffRoute, 'POST', room007, { status: 'ready' })).status, 200);
    assert.equal((await (await request('/operations', 'GET', registrarStaff)).json()).handoffs[0].handoff, 'ready');
    const next = '/operations/queues/registrar/next';
    assert.equal((await request(next, 'POST', admin, { currentId: null })).status, 403);
    assert.equal((await request(next, 'POST', registrarStaff, { currentId: null })).status, 200);
    assert.equal((await request(next, 'POST', registrarStaff, { currentId: null })).status, 409);
    assert.equal((await (await request('/tickets', 'GET', applicant)).json())[0].status, 'called');
    assert.equal((await request(next, 'POST', registrarStaff, { currentId: ticket.id })).status, 200);
    assert.equal((await (await request('/tickets', 'GET', applicant)).json())[0].status, 'completed');
    const overview = await (await request('/admin/overview', 'GET', admin)).json();
    assert.equal(overview.days[0].completed, 1);
    assert.equal(overview.days[0].rooms.find(room => room.room === 'Room 007').completed, 1);
    assert.equal(overview.accounts.inside_007, 2);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('circular MIU code PNG decodes back to the exact unique ticket code and supports manual booking-number lookup', async () => {
  const tokens = [randomUUID(), randomUUID(), randomUUID()];
  for (const token of tokens) {
    const buffer = await renderTicketQr(token);
    const png = PNG.sync.read(buffer);
    assert.ok(png.width >= 600 && png.width === png.height);
    assert.deepEqual([png.data[0], png.data[1], png.data[2]], [255, 255, 255]);
    const decoded = decodeMiuCircleCode(new Uint8ClampedArray(png.data), png.width, png.height);
    assert.equal(decoded, tokenToCodeHex(token));
  }
  // Manual booking-number check-in (e.g., R001) also works cleanly
  const state = initialState();
  const day = '2026-12-04';
  const user = { id: 'u1', role: 'applicant', display_name: 'Applicant' };
  const t = reserve(state, user, 'registrar', { requestId: randomUUID(), day, start: '08:30', education: 'British' }, { day, minute: 480 });
  const checked = checkIn(state, t.label.toLowerCase(), 'Manual label', { day, minute: 485 });
  assert.equal(checked.id, t.id);
  assert.equal(checked.status, 'checked_in');
});

test('unique tokens, single-use check-in with timestamp, missed-appointment rebooking and late admission', () => {
  const state = initialState();
  const day = '2026-12-04';
  const alice = { id: 'alice', role: 'applicant', display_name: 'Alice' };
  const bob = { id: 'bob', role: 'applicant', display_name: 'Bob' };

  const reqA1 = { requestId: randomUUID(), day, start: '08:30', education: 'British' };
  const a1 = reserve(state, alice, 'registrar', reqA1, { day, minute: 8 * 60 });
  // Retrying the same request returns the original ticket and token
  assert.deepEqual(reserve(state, alice, 'registrar', reqA1, { day, minute: 8 * 60 + 1 }), a1);
  // Different service on the same date stays independent
  const aFinance = reserve(state, alice, 'finance', { requestId: randomUUID(), day, start: '08:30' }, { day, minute: 8 * 60 });
  assert.notEqual(aFinance.token, a1.token);
  // Same service on tomorrow stays independent
  const aTomorrow = reserve(state, alice, 'registrar', { requestId: randomUUID(), day: '2026-12-05', start: '08:30', education: 'British' }, { day, minute: 8 * 60 });
  assert.notEqual(aTomorrow.token, a1.token);

  // Second reservation for same service & date blocked while window is still open
  assert.throws(
    () => reserve(state, alice, 'registrar', { requestId: randomUUID(), day, start: '09:30', education: 'British' }, { day, minute: 8 * 60 + 45 }),
    /already have an active reservation/,
  );

  // Bob books #2, checks in once, and cannot check in twice
  const b1 = reserve(state, bob, 'registrar', { requestId: randomUUID(), day, start: '08:30', education: 'British' }, { day, minute: 8 * 60 });
  assert.notEqual(b1.token, a1.token);
  const checkedBob = checkIn(state, b1.token, 'On time', { day, minute: 8 * 60 + 40 }, { timestamp: 1700000001000 });
  assert.equal(checkedBob.checkedInAt, 1700000001000);
  assert.throws(() => checkIn(state, b1.token, '', { day, minute: 8 * 60 + 41 }), /already been checked in/);

  // Window ended (09:05), but Bob (#2) hasn't been called yet -> Alice's turn hasn't passed -> rebooking still blocked
  assert.throws(
    () => reserve(state, alice, 'registrar', { requestId: randomUUID(), day, start: '09:30', education: 'British' }, { day, minute: 9 * 60 + 5 }),
    /queue turn has not passed/,
  );

  // Staff calls Bob (#2) at 08:50 -> turn passed, but window hasn't ended yet -> rebooking still blocked
  callNext(state, 'registrar', null, { day, minute: 8 * 60 + 50 }, 1700000002000);
  assert.throws(
    () => reserve(state, alice, 'registrar', { requestId: randomUUID(), day, start: '09:30', education: 'British' }, { day, minute: 8 * 60 + 55 }),
    /already have an active reservation/,
  );

  // Now BOTH window ended (09:05 >= 09:00) AND turn passed (Bob #2 called > Alice #1) -> rebooking succeeds
  const a2 = reserve(state, alice, 'registrar', { requestId: randomUUID(), day, start: '09:30', education: 'British' }, { day, minute: 9 * 60 + 5 });
  assert.notEqual(a2.id, a1.id);
  assert.notEqual(a2.token, a1.token);
  assert.equal(a1.status, 'replaced');
  assert.equal(a1.replacedBy, a2.id);

  // Old replaced QR cannot check in (normal or late)
  assert.throws(() => checkIn(state, a1.token, '', { day, minute: 9 * 60 + 10 }), /replaced/);
  assert.throws(() => checkIn(state, a1.token, '', { day, minute: 9 * 60 + 10 }, { admitLate: true }), /replaced/);

  // Late arrival before rebooking: requires explicit admitLate and does not interrupt currently served Bob (#2)
  const carol = { id: 'carol', role: 'applicant', display_name: 'Carol' };
  const c1 = reserve(state, carol, 'registrar', { requestId: randomUUID(), day, start: '09:00', education: 'American' }, { day, minute: 8 * 60 });
  assert.throws(
    () => checkIn(state, c1.token, '', { day, minute: 9 * 60 + 35 }),
    error => error.status === 409 && error.code === 'LATE_ARRIVAL' && error.ticket?.label === c1.label,
  );
  const admitted = checkIn(state, c1.token, 'Traffic delay', { day, minute: 9 * 60 + 35 }, { admitLate: true, timestamp: 1700000003000 });
  assert.equal(admitted.status, 'checked_in');
  assert.equal(admitted.admittedLate, true);
  assert.equal(admitted.checkedInAt, 1700000003000);
  // Bob is still being served uninterrupted
  assert.equal(b1.status, 'called');
  assert.equal(queueStatus(state, 'registrar', day).nowServing, b1.label);
  // Carol cannot check in again or rebook after late admission
  assert.throws(() => checkIn(state, c1.token, '', { day, minute: 9 * 60 + 36 }, { admitLate: true }), /already been checked in/);
  assert.throws(
    () => reserve(state, carol, 'registrar', { requestId: randomUUID(), day, start: '10:00', education: 'American' }, { day, minute: 9 * 60 + 36 }),
    /already checked in/,
  );
});

test('simultaneous rebooking and late admission are mutually exclusive over HTTP', async () => {
  const state = initialState();
  const day = '2026-12-04';
  let currentMinute = 8 * 60;
  const password = 'test-account-password';
  const hash = hashPassword(password);
  const accounts = [
    { id: 'applicant1', username: 'applicant1', display_name: 'Applicant One', role: 'applicant', password_hash: hash },
    { id: 'applicant2', username: 'applicant2', display_name: 'Applicant Two', role: 'applicant', password_hash: hash },
    { id: 'outside', username: 'outside', display_name: 'Outside Usher', role: 'outside', password_hash: hash },
    { id: 'registrar', username: 'registrar', display_name: 'Registrar Staff', role: 'registrar', password_hash: hash },
  ];
  const store = { pool: null, read: async () => structuredClone(state), change: async mutate => mutate(state) };
  const server = (await createApp({}, { store, accounts, clock: () => ({ day, minute: currentMinute }) })).listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const request = (path, method = 'GET', cookie, data) => fetch(base + path, {
    method,
    headers: { ...(cookie && { cookie }), ...(method !== 'GET' && { origin: 'http://localhost:5173', 'content-type': 'application/json' }) },
    body: method !== 'GET' ? JSON.stringify(data || {}) : undefined,
  });
  async function login(username) {
    const response = await request('/session/password', 'POST', null, { username, password });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  try {
    const app1 = await login('applicant1');
    const app2 = await login('applicant2');
    const usher = await login('outside');
    const registrar = await login('registrar');

    // Both book 08:30–09:00
    assert.equal((await request('/services/registrar/reservations', 'POST', app1, { day, start: '08:30', education: 'British', requestId: randomUUID() })).status, 201);
    assert.equal((await request('/services/registrar/reservations', 'POST', app2, { day, start: '08:30', education: 'British', requestId: randomUUID() })).status, 201);
    const [t1] = await (await request('/tickets', 'GET', app1)).json();
    const [t2] = await (await request('/tickets', 'GET', app2)).json();

    // Verify circular MIU code endpoint decodes to t1's unique code
    const qrRes = await request('/tickets/' + t1.id + '/qr', 'GET', app1);
    assert.equal(qrRes.status, 200);
    const qrPng = PNG.sync.read(Buffer.from(await qrRes.arrayBuffer()));
    assert.equal(decodeMiuCircleCode(new Uint8ClampedArray(qrPng.data), qrPng.width, qrPng.height), tokenToCodeHex(t1.token));

    // Applicant 2 checks in and gets called, then time moves past 09:00 so Applicant 1 is eligible for rebooking OR late admission
    currentMinute = 8 * 60 + 40;
    assert.equal((await request('/operations/check-in', 'POST', usher, { code: t2.token })).status, 200);
    assert.equal((await request('/operations/queues/registrar/next', 'POST', registrar, { currentId: null })).status, 200);
    currentMinute = 9 * 60 + 5;

    // Fire rebooking and late admission simultaneously
    const [rebookRes, lateRes] = await Promise.all([
      request('/services/registrar/reservations', 'POST', app1, { day, start: '09:30', education: 'British', requestId: randomUUID() }),
      request('/operations/check-in', 'POST', usher, { code: t1.token, admitLate: true }),
    ]);

    const outcomes = [rebookRes.status, lateRes.status].sort((a, b) => a - b);
    assert.ok(
      (outcomes[0] === 200 && outcomes[1] === 409) || (outcomes[0] === 201 && outcomes[1] === 409),
      `Expected one success (200/201) and one 409 conflict, got ${outcomes.join(', ')}`,
    );
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('local role switching is limited to the linked administrator and uses isolated data', async () => {
  const password = 'test-account-password';
  const hash = hashPassword(password);
  const email = 'tester@miuegypt.edu.eg';
  const accounts = [
    { id: 'admin', username: 'admin', email, google_subject: 'linked', display_name: 'Test Admin', role: 'admin', password_hash: hash },
    { id: 'student', username: 'student', email: 'student@miuegypt.edu.eg', google_subject: 'another', display_name: 'Test Student', role: 'student', password_hash: hash },
  ];
  const state = initialState();
  const clock = { day: '2026-12-04', minute: 480 };
  const store = { pool: null, read: async () => structuredClone(state), change: async mutate => mutate(state) };
  const app = await createApp({ LOCAL_TEST_ADMIN_EMAIL: email }, { store, accounts, clock: () => clock });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const request = (path, { cookie, body, origin = 'http://localhost:5173' } = {}) => fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(cookie && { cookie }), ...(body !== undefined && { origin, 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  async function login(username) {
    const response = await request('/session/password', { body: { username, password } });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  try {
    const cookie = await login('admin');
    const student = await login('student');
    const switchRole = (role, session = cookie) => request('/session/test-role', { cookie: session, body: { role } });
    assert.equal((await switchRole('admin', student)).status, 403);
    assert.equal((await request('/session/test-role', { body: { role: 'admin' } })).status, 403);
    assert.equal((await request('/session/test-role', { cookie, body: { role: 'admin' }, origin: 'http://localhost:9999' })).status, 403);
    assert.equal((await switchRole('disabled')).status, 400);
    for (const role of roles) {
      assert.equal((await switchRole(role)).status, 200);
      const { user } = await (await request('/session', { cookie })).json();
      assert.equal(user.role, role);
      assert.equal(user.testRole, role);
    }

    await switchRole('applicant');
    assert.equal((await request('/admin/overview', { cookie })).status, 403);
    const reservation = await request('/services/registrar/reservations', { cookie, body: {
      requestId: randomUUID(), day: clock.day, start: '08:30', education: 'British',
    } });
    assert.equal(reservation.status, 201);
    const [ticket] = await (await request('/tickets', { cookie })).json();
    assert.equal(state.tickets.length, 0);
    await switchRole('outside');
    assert.equal((await request('/operations/check-in', { cookie, body: { code: ticket.token } })).status, 200);
    await switchRole('inside_007');
    assert.equal((await (await request('/operations', { cookie })).json()).handoffs[0].id, ticket.id);
    await switchRole('admin');
    const overview = await (await request('/admin/overview', { cookie })).json();
    assert.equal(overview.history.total, 1);
    assert.equal((await request('/admin/accounts', { cookie, body: { role: 'student', identifier: 'sample@miuegypt.edu.eg', name: 'Test Account' } })).status, 201);
    assert.equal(accounts.length, 2);
    await switchRole(null);
    const live = await (await request('/admin/overview', { cookie })).json();
    assert.equal(live.history.total, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('staff working count syncs live with on-duty advisors and scales wait estimates', async () => {
  const state = initialState();
  const day = '2026-12-04';
  const s1 = { id: 'stu1', role: 'student', display_name: 'Student 1' };
  const s2 = { id: 'stu2', role: 'student', display_name: 'Student 2' };
  const t1 = reserve(state, s1, 'advising', { requestId: randomUUID(), day, start: '08:30' }, { day, minute: 480 });
  const t2 = reserve(state, s2, 'advising', { requestId: randomUUID(), day, start: '08:30' }, { day, minute: 480 });
  checkIn(state, t1.token, '', { day, minute: 485 });
  checkIn(state, t2.token, '', { day, minute: 486 });

  assert.equal(queueStatus(state, 'advising', day).staffWorking, 0);
  assert.equal(queueStatus(state, 'advising', day).estimatedMinutes, 10);

  setStaffDuty(state, 'advising', { id: 'adv1', display_name: 'Advisor 1' }, true);
  assert.equal(queueStatus(state, 'advising', day).staffWorking, 1);
  assert.equal(queueStatus(state, 'advising', day).estimatedMinutes, 10);

  setStaffDuty(state, 'advising', { id: 'adv2', display_name: 'Advisor 2' }, true);
  assert.equal(queueStatus(state, 'advising', day).staffWorking, 2);
  assert.equal(queueStatus(state, 'advising', day).estimatedMinutes, 5);

  setStaffDuty(state, 'advising', { id: 'adv1', display_name: 'Advisor 1' }, false);
  assert.equal(queueStatus(state, 'advising', day).staffWorking, 1);
  assert.equal(queueStatus(state, 'advising', day).estimatedMinutes, 10);
});
