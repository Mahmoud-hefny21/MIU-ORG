import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PNG } from 'pngjs';
import { createApp } from '../server/index.js';
import { hashPassword, roles } from '../server/auth.js';
import { renderTicketQr, tokenToCodeHex } from '../server/qr.js';
import { canReleaseQueueNumber, canRestoreQueueNumber } from '../server/queue-numbering.js';
import { decodeMiuCircleCode } from '../src/circle-decoder.js';
import { bookingDateRingCode } from '../src/circle-schedule.js';
import { arrivalHours, arrivalQrExpired, remainingDayCapacity, cairoNow, callNext, checkIn, dayBookingState, initialState, queueStatus, reserve, setStaffDuty, uniqueToken, updateSettings } from '../server/queue.js';

test('an expired arrival pass does not require replacing the old booking', () => {
  const state = initialState();
  const today = { day: '2026-12-08', minute: 9 * 60 };
  const user = { id: 'applicant', role: 'applicant', display_name: 'Applicant' };
  const old = reserve(state, user, 'finance', { requestId: randomUUID(), day: today.day }, today);
  const tomorrow = '2026-12-09';
  assert.equal(dayBookingState(state, user, 'finance', tomorrow, { ...today, minute: 17 * 60 }).status, 'change_day');
  const afterExpiry = { ...today, minute: 18 * 60 };
  assert.equal(dayBookingState(state, user, 'finance', tomorrow, afterExpiry).status, 'available');
  assert.equal(queueStatus(state, 'finance', today.day, null, null, afterExpiry).peopleAhead, 0);
  reserve(state, user, 'finance', { requestId: randomUUID(), day: tomorrow }, afterExpiry);
  assert.equal(old.status, 'booked');
});

test('cancellation reuses only the tail number and preserves the cancelled QR identity', () => {
  for (const customNumbering of [false, true]) {
    const state = initialState();
    const clock = { day: '2026-12-04', minute: 9 * 60 };
    const book = id => reserve(state, { id, role: 'applicant', display_name: id }, 'registrar',
      { requestId: randomUUID(), education: 'British', day: clock.day }, clock);
    if (customNumbering) state.roomNumbering = {
      'Room 007': { first: 1, last: 20, prefix: 'R-', digits: 3, reset: 'daily' },
    };
    const first = book('first');
    const second = book('second');
    first.status = 'cancelled';
    first.numberReleased = canReleaseQueueNumber(state, first);
    assert.equal(first.numberReleased, false);
    second.status = 'cancelled';
    second.numberReleased = canReleaseQueueNumber(state, second);
    assert.equal(second.numberReleased, true);
    assert.equal(canRestoreQueueNumber(state, second), true);
    const next = book('next');
    assert.equal(next.label, second.label);
    assert.notEqual(next.token, second.token);
    assert.equal(canRestoreQueueNumber(state, second), false);
    assert.throws(() => checkIn(state, second.token, '', clock), /cancelled/);
    assert.equal(checkIn(state, next.label, '', clock).id, next.id);
  }
});

test('QR allocation rejects a matching visual code even when the full token differs', () => {
  const state = initialState();
  const old = '12345678-1234-4000-8000-000000000000';
  const collision = '12345678-1234-4000-8000-000000000001';
  const fresh = '23456789-1234-4000-8000-000000000000';
  state.tickets.push({ token: old, status: 'cancelled' });
  assert.notEqual(old, collision);
  assert.equal(tokenToCodeHex(old), tokenToCodeHex(collision));
  const candidates = [collision, fresh];
  assert.equal(uniqueToken(state, () => candidates.shift()), fresh);
  assert.throws(() => uniqueToken(state, () => collision), /unique QR pass/);
});

test('Cairo date, operating hours and independent queue positions', () => {
  const now = cairoNow(new Date('2026-12-01T22:15:00Z'));
  assert.deepEqual(now, { day: '2026-12-02', minute: 15 });
  const state = initialState();
  assert.equal(remainingDayCapacity(state, 'registrar', now), 104);
  assert.deepEqual(arrivalHours, { start: '08:30', end: '15:00' });
  const user = { id: 'applicant', role: 'applicant', display_name: 'Test' };
  const reserveInput = { requestId: randomUUID(), day: now.day, start: '08:30', education: 'Egyptian Thanaweya Amma' };
  assert.equal(reserve(state, user, 'registrar', reserveInput, now).room, 'Room OOB');
  assert.equal(reserve(state, user, 'finance', reserveInput, now).label, 'F001');
  // A booking that has not arrived yet is still ahead of anyone who books later; staff "waiting" counts arrivals only.
  assert.deepEqual(['peopleAhead', 'notArrived', 'waiting'].map(field => queueStatus(state, 'finance', now.day)[field]), [1, 1, 0]);
  // Registrar rooms run separate lines.
  assert.equal(queueStatus(state, 'registrar', now.day, null, 'Room OOB').peopleAhead, 1);
  assert.equal(queueStatus(state, 'registrar', now.day, null, 'Room 007').peopleAhead, 0);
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
  assert.equal(dayAfter.status, 'booked');
  const ticket = reserve(state, user, 'finance', input, clock);
  assert.equal(ticket.day, input.day);
  assert.equal(ticket.label, 'F001');
  assert.equal(dayAfter.status, 'replaced');
  assert.equal(dayAfter.replacedBy, ticket.id);
  assert.equal(remainingDayCapacity(state, 'finance', { day: dayAfter.day, minute: 0 }), 1);
  assert.notEqual(dayAfter.token, ticket.token);
  assert.equal(reserve(state, user, 'finance', input, clock).id, ticket.id);
  assert.throws(() => reserve(state, user, 'finance', { ...input, requestId: randomUUID() }, clock), /no longer available/);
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
    const staffEmail = { name: 'Registrar helper', identifier: 'helper@miuegypt.edu.eg', role: 'registrar' };
    assert.equal((await request('/admin/accounts', 'POST', admin, { ...staffEmail, identifier: 'usher@example.com' })).status, 400);
    const created = await request('/admin/accounts', 'POST', admin, staffEmail);
    assert.equal(created.status, 201);
    const account = await created.json();
    assert.equal(account.role, 'registrar');
    assert.equal((await request('/admin/accounts', 'POST', admin, { ...staffEmail, identifier: 'old@miuegypt.edu.eg', role: 'outside' })).status, 400);
    assert.equal(Object.hasOwn(account, 'password_hash'), false);
    assert.equal((await request('/admin/accounts/' + account.id + '/role', 'PUT', admin, { role: 'advising_staff' })).status, 200);
    const key = '/services/registrar';
    assert.equal((await request(key, 'GET', student)).status, 403);
    assert.deepEqual((await (await request('/services', 'GET', student)).json()).map(item => item.id), ['advising']);
    const settings = '/operations/queues/registrar/settings';
    assert.equal((await request(settings, 'PUT', admin, { start: '08:30', end: '15:00', capacity: 1 })).status, 200);
    const service = await (await request(key, 'GET', applicant)).json();
    assert.equal(service.bookingDays[0].remaining, 1);
    assert.equal(Object.hasOwn(service.bookingDays[0], 'slots'), false);
    const data = { day: service.day, education: 'British', requestId: randomUUID() };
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
    assert.equal((await request('/tickets/' + ticket.id + '/cancel', 'POST', applicant, { day: ticket.day, start: ticket.start })).status, 200);
    assert.equal((await (await request('/tickets', 'GET', applicant)).json())[0].status, 'cancelled');
    assert.equal((await request(qr, 'GET', applicant)).status, 409);
    assert.equal((await request('/tickets/' + ticket.id + '/restore', 'POST', applicant, {})).status, 200);
    assert.equal((await (await request('/tickets', 'GET', applicant)).json())[0].status, 'booked');
    assert.equal((await request(qr, 'GET', applicant)).headers.get('content-type'), 'image/png');
    assert.equal((await request('/operations/lookup', 'POST', applicant, { code: ticket.token })).status, 403);
    assert.equal((await request('/operations/lookup', 'POST', student, { code: ticket.token })).status, 403);
    const lookupRes = await request('/operations/lookup', 'POST', admin, { code: ticket.token });
    assert.equal(lookupRes.status, 200);
    const lookedUp = await lookupRes.json();
    assert.equal(lookedUp.label, ticket.label);
    assert.equal(lookedUp.room, 'Room 007');
    assert.equal(lookedUp.education, 'British');
    assert.equal(lookedUp.status, 'booked');
    assert.equal((await request('/operations/lookup', 'POST', admin, { code: 'non-existent-qr' })).status, 404);
    const verify = { code: ticket.token, note: 'Test arrival' };
    assert.equal((await request('/operations/check-in', 'POST', applicant, verify)).status, 403);
    assert.equal((await request('/operations/check-in', 'POST', student, verify)).status, 403);
    assert.equal((await request('/operations/check-in', 'POST', admin, verify)).status, 200);
    assert.equal((await request(qr, 'GET', applicant)).status, 409);
    const handoffs = await (await request('/operations', 'GET', registrarStaff)).json();
    assert.equal(handoffs.handoffs[0].handoff, 'received');
    assert.equal(handoffs.handoffs[0].id, ticket.id);
    const handoffRoute = '/operations/handoff/' + ticket.id;
    assert.equal((await request(handoffRoute, 'POST', student, { status: 'preparing' })).status, 404);
    assert.equal((await request(handoffRoute, 'POST', admin, { status: 'preparing' })).status, 200);
    assert.equal((await request(handoffRoute, 'POST', admin, { status: 'ready' })).status, 200);
    assert.equal((await (await request('/operations', 'GET', registrarStaff)).json()).handoffs[0].handoff, 'ready');
    const next = '/operations/queues/registrar/next';
    assert.equal((await request(next, 'POST', admin, { currentId: null })).status, 403);
    assert.equal((await request(next, 'POST', registrarStaff, { currentId: null })).status, 200);
    assert.equal((await request(next, 'POST', registrarStaff, { currentId: null })).status, 409);
    assert.equal((await (await request('/tickets', 'GET', applicant)).json())[0].status, 'called');
    assert.equal((await request('/session/logout', 'POST', registrarStaff, {})).status, 409);
    assert.equal((await request(next, 'POST', registrarStaff, { currentId: ticket.id })).status, 200);
    assert.equal((await (await request('/tickets', 'GET', applicant)).json())[0].status, 'completed');
    assert.equal((await request('/session/logout', 'POST', registrarStaff, {})).status, 200);
    assert.equal((await (await request('/operations', 'GET', admin)).json()).queues.find(queue => queue.key === 'registrar').staffWorking, 0);
    const overview = await (await request('/admin/overview', 'GET', admin)).json();
    assert.equal(overview.days[0].completed, 1);
    assert.equal(overview.days[0].rooms.find(room => room.room === 'Room 007').completed, 1);
    assert.equal(overview.accounts.advising_staff, 2);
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

test('unique tokens, single-use check-in with timestamp, next-day rebooking and late admission', () => {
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

  callNext(state, 'registrar', null, { day, minute: 8 * 60 + 50 }, 1700000002000);
  assert.throws(() => reserve(state, alice, 'registrar', { ...reqA1, requestId: randomUUID() }, { day, minute: 900 }), /no longer available/);
  const a2 = reserve(state, alice, 'registrar', { requestId: randomUUID(), day: '2026-12-05', education: 'British' }, { day, minute: 905 });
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
  const staff = { id: 'registrar-staff' };
  setStaffDuty(state, 'registrar', staff, true, Date.now(), 'Another room', day);
  assert.throws(() => checkIn(state, c1.token, '', { day, minute: 15 * 60 + 35 }, { admitLate: true }), /No staff are on duty/);
  setStaffDuty(state, 'registrar', staff, true, Date.now(), c1.room, day);
  const endDuty = { day, minute: 16 * 60 };
  setStaffDuty(state, 'registrar', staff, false, Date.now(), null, day, endDuty);
  assert.equal(arrivalQrExpired(state, c1, { day, minute: 16 * 60 + 59 }), false);
  assert.equal(arrivalQrExpired(state, c1, { day, minute: 17 * 60 }), true);
  setStaffDuty(state, 'registrar', staff, true, Date.now(), c1.room, day, { day, minute: 16 * 60 + 10 });
  assert.throws(() => checkIn(state, c1.token, '', { day, minute: 18 * 60 }, { admitLate: true }), /expired/);
  assert.throws(
    () => checkIn(state, c1.token, '', { day, minute: 15 * 60 + 35 }),
    error => error.status === 409 && error.code === 'LATE_ARRIVAL' && error.ticket?.label === c1.label,
  );
  const admitted = checkIn(state, c1.token, 'Traffic delay', { day, minute: 15 * 60 + 35 }, { admitLate: true, timestamp: 1700000003000 });
  assert.equal(admitted.status, 'checked_in');
  assert.equal(admitted.admittedLate, true);
  assert.equal(admitted.checkedInAt, 1700000003000);
  // Bob is still being served uninterrupted
  assert.equal(b1.status, 'called');
  assert.equal(queueStatus(state, 'registrar', day).nowServing, b1.label);
  // Carol cannot check in again or rebook after late admission
  assert.throws(() => checkIn(state, c1.token, '', { day, minute: 9 * 60 + 36 }, { admitLate: true }), /already been checked in/);
  assert.throws(
    () => reserve(state, carol, 'registrar', { requestId: randomUUID(), day, start: '10:00', education: 'American' }, { day, minute: 14 * 60 + 36 }),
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
    { id: 'desk', username: 'desk', display_name: 'Admissions Office', role: 'admissions_office', password_hash: hash },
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
    const usher = await login('desk');
    const registrar = await login('registrar');

    // Both book the same visit day.
    assert.equal((await request('/services/registrar/reservations', 'POST', app1, { day, start: '08:30', education: 'British', requestId: randomUUID() })).status, 201);
    assert.equal((await request('/services/registrar/reservations', 'POST', app2, { day, start: '08:30', education: 'British', requestId: randomUUID() })).status, 201);
    const [t1] = await (await request('/tickets', 'GET', app1)).json();
    const [t2] = await (await request('/tickets', 'GET', app2)).json();

    // Verify circular MIU code endpoint decodes to t1's unique code
    const qrRes = await request('/tickets/' + t1.id + '/qr', 'GET', app1);
    assert.equal(qrRes.status, 200);
    const qrPng = PNG.sync.read(Buffer.from(await qrRes.arrayBuffer()));
    const code = tokenToCodeHex(t1.token);
    assert.equal(decodeMiuCircleCode(new Uint8ClampedArray(qrPng.data), qrPng.width, qrPng.height),
      code + '.' + bookingDateRingCode(code, t1.day));

    currentMinute = 18 * 60;
    assert.equal((await request('/tickets/' + t1.id + '/qr', 'GET', app1)).status, 409);
    assert.equal((await (await request('/tickets', 'GET', app1)).json())[0].qrExpired, true);
    assert.equal((await request('/operations/lookup', 'POST', usher, { code: t1.token })).status, 409);

    // Applicant 2 checks in and gets called, then time moves past closing so Applicant 1 is eligible for rebooking OR late admission
    currentMinute = 8 * 60 + 40;
    assert.equal((await request('/operations/check-in', 'POST', usher, { code: t2.token })).status, 200);
    assert.equal((await request('/operations/queues/registrar/next', 'POST', registrar, { currentId: null })).status, 200);
    currentMinute = 15 * 60 + 5;

    // Fire rebooking and late admission simultaneously
    const [rebookRes, lateRes] = await Promise.all([
      request('/services/registrar/reservations', 'POST', app1, { day: '2026-12-05', replaceIds: [t1.id], education: 'British', requestId: randomUUID() }),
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

test('after 3 PM today is removed from booking options and usher scan receives applicant details and notes', async () => {
  const state = initialState();
  const day = '2026-12-08';
  const password = 'test-account-password';
  const hash = hashPassword(password);
  const accounts = [
    { id: 'app', username: 'app', display_name: 'Nada Hassan', role: 'applicant', password_hash: hash },
    { id: 'desk', username: 'desk', display_name: 'Admissions Office', role: 'admissions_office', password_hash: hash },
  ];
  const store = { pool: null, read: async () => structuredClone(state), change: async mutate => mutate(state) };
  let clock = { day, minute: 15 * 60 + 10 };
  const server = (await createApp({}, { store, accounts, clock: () => clock })).listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const request = (path, method = 'GET', cookie, data) => fetch(base + path, {
    method,
    headers: { ...(cookie && { cookie }), ...(method !== 'GET' && { origin: 'http://localhost:5173', 'content-type': 'application/json' }) },
    body: method !== 'GET' ? JSON.stringify(data || {}) : undefined,
  });
  try {
    const login = async username => (await request('/session/password', 'POST', null, { username, password })).headers.get('set-cookie').split(';')[0];
    const appCookie = await login('app');
    const deskCookie = await login('desk');

    const availAfterClosing = await (await request('/services/registrar', 'GET', appCookie)).json();
    assert.equal(availAfterClosing.closedToday, true);
    assert.deepEqual(availAfterClosing.bookingDays.map(d => d.day), ['2026-12-09', '2026-12-10']);

    const booked = await request('/services/registrar/reservations', 'POST', appCookie, {
      day: '2026-12-09',
      education: 'British',
      requestId: randomUUID(),
      firstName: 'Nada',
      secondName: 'Hassan',
      studentId: '2023/10568',
      faculty: 'Pharmacy',
      purpose: 'Document review',
      note: 'Bringing stamped transcript',
    });
    assert.equal(booked.status, 201);
    const [ticket] = await (await request('/tickets', 'GET', appCookie)).json();
    assert.equal(ticket.visit?.purpose, 'Document review');
    assert.equal(ticket.note, 'Bringing stamped transcript');

    clock = { day: '2026-12-09', minute: 9 * 60 };
    const scanned = await (await request('/operations/lookup', 'POST', deskCookie, { code: ticket.token })).json();
    assert.equal(scanned.visit?.studentId, '2023/10568');
    assert.equal(scanned.visit?.faculty, 'Pharmacy (Pharm D)');
    assert.equal(scanned.visit?.purpose, 'Document review');
    assert.equal(scanned.note, 'Bringing stamped transcript');

    // Empty usher note preserves the applicant's ticket note on check-in
    const checked = await request('/operations/check-in', 'POST', deskCookie, { code: ticket.token, note: '' });
    assert.equal(checked.status, 200);
    assert.equal(state.tickets[0].note, 'Bringing stamped transcript');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
