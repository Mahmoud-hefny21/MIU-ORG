import { randomUUID } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { admissionsFixture, fixtureDay } from '../scripts/admissions-test-fixture.js';
import { tokenToCodeHex } from '../server/qr.js';
import { bookingDateRingCode, scheduleRingCode } from '../src/circle-schedule.js';

function apiFor(fixture, cookie) {
  return (path, body, method) => fixture.request(path, { cookie, body, method });
}

test('authorized service staff can change the visit day and retire the previous QR', async t => {
  const fixture = await admissionsFixture();
  t.after(() => fixture.close());
  const applicant = apiFor(fixture, await fixture.login('applicant'));
  const staff = apiFor(fixture, await fixture.login('first'));
  const booking = await json(await applicant('/services/registrar/reservations', {
    requestId: randomUUID(), day: fixtureDay, start: '08:30', education: 'American',
  }), 201);
  const [original] = await json(await applicant('/tickets'));
  const lookup = { code: original.token };
  assert.equal((await applicant('/operations/reschedule/lookup', lookup)).status, 404);
  const { days } = await json(await staff('/operations/reschedule/lookup', lookup));
  assert.ok(days.length && days.every(day => day !== fixtureDay));
  const path = '/operations/reschedule/' + booking.id;
  const update = { originalDay: fixtureDay, originalStart: original.start, day: days[0] };
  assert.equal((await applicant(path, update, 'PUT')).status, 404);
  const code = tokenToCodeHex(original.token);
  assert.equal((await staff('/operations/reschedule/lookup', { code: code + '.' + scheduleRingCode(code, original) })).status, 200);
  await json(await staff(path, update, 'PUT'));
  assert.equal((await staff(path, update, 'PUT')).status, 409);
  const [moved] = await json(await applicant('/tickets'));
  assert.equal(moved.id, original.id);
  assert.equal(moved.day, days[0]);
  assert.notEqual(tokenToCodeHex(moved.token), tokenToCodeHex(original.token));
  assert.equal((await staff('/operations/reschedule/lookup', { code: tokenToCodeHex(original.token) })).status, 409);
  assert.equal((await json(await staff('/operations/reschedule/lookup', { code: tokenToCodeHex(moved.token) + '.' + bookingDateRingCode(tokenToCodeHex(moved.token), moved.day) }))).label, moved.label);
});

async function json(response, status = 200) {
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return body;
}

test('assigned Outside, room ushers, leaders and multiple staff use the same queue atomically', async t => {
  const fixture = await admissionsFixture();
  t.after(() => fixture.close());
  const users = ['admin', 'office', 'leader', 'assistant', 'outside', 'inside', 'oob', 'stranger', 'legacy', 'first', 'second', 'applicant'];
  const sessions = Object.fromEntries(await Promise.all(users.map(async name => [name, apiFor(fixture, await fixture.login(name))])));
  const { admin, office, leader, assistant, outside, inside, oob, stranger, legacy, first, second, applicant } = sessions;

  const team = await json(await office('/admissions/teams', { name: 'Fixture team' }), 201);
  const season = await json(await office('/admissions/seasons', { name: 'Fixture season', start: '2026-07-01', end: '2026-09-30' }), 201);
  const scope = { teamId: team.id, seasonId: season.id };
  const membership = {};
  for (const [index, [name, role]] of Object.entries({ leader: 'leader', assistant: 'assistant', outside: 'senior', inside: 'junior', oob: 'junior' }).entries()) {
    membership[name] = await json(await office('/admissions/memberships', { ...scope, name, role, active: true, revision: 0,
      email: name + '@miuegypt.edu.eg', studentId: '00' + (index + 1) }, 'PUT'));
  }
  const assignments = [];
  for (const [name, capability] of [['outside', 'outside'], ['inside', 'room_007'], ['oob', 'room_oob']]) {
    const task = await json(await leader('/admissions/tasks', { ...scope, name, capability }));
    assignments.push({ memberId: membership[name].id, taskId: task.id });
  }
  const schedule = { ...scope, day: fixtureDay, assignments };
  await json(await assistant('/admissions/schedules', { ...schedule, revision: 0, publish: false }));
  assert.equal((await outside('/operations')).status, 403);
  assert.equal((await outside('/operations/walk-ins', {})).status, 403);
  await json(await leader('/admissions/schedules', { ...schedule, revision: 1, publish: true }));
  assert.equal((await stranger('/operations')).status, 403);
  // Old permanent usher accounts become ordinary students: no task, no tools.
  assert.equal((await json(await legacy('/session'))).user.role, 'student');
  assert.equal((await legacy('/operations')).status, 403);
  assert.equal((await admin('/admissions/cutover', { confirm: true })).status, 404);

  const booking = await json(await applicant('/services/registrar/reservations', { day: fixtureDay, start: '08:30',
    education: 'American', requestId: randomUUID() }), 201);
  const [ticket] = await json(await applicant('/tickets'));
  assert.equal(ticket.id, booking.id);
  assert.equal(ticket.label, 'R001');
  assert.equal((await oob('/operations/reschedule/lookup', { code: ticket.token })).status, 200);
  assert.equal((await stranger('/operations/reschedule/lookup', { code: ticket.token })).status, 404);
  const visit = { studentId: '00029', firstName: 'Sample', secondName: 'Visitor', major: 'Pharmacy', purpose: 'Documents' };
  assert.equal((await inside('/operations/check-in', { code: ticket.token, visit })).status, 403, 'a room task does not scan');
  await json(await outside('/operations/check-in', { code: ticket.token, visit }));
  assert.equal((await json(await inside('/operations'))).handoffs[0].visit.studentId, '00029');
  assert.equal((await json(await oob('/operations'))).handoffs.length, 0);
  await json(await outside('/operations/handoff/' + ticket.id + '/details', { purpose: 'Document completion' }, 'PUT'));
  const request = await json(await inside('/operations/handoff/' + ticket.id + '/file', {}), 201);
  assert.equal(request.studentId, '00029');
  assert.equal((await inside('/operations/handoff/' + ticket.id + '/file', {})).status, 409);
  const filePath = '/operations/files/' + request.id;
  const claims = await Promise.all([leader(filePath, { status: 'searching' }, 'PUT'), assistant(filePath, { status: 'searching' }, 'PUT')]);
  assert.deepEqual(claims.map(response => response.status).sort(), [200, 409]);
  const claimant = claims[0].ok ? leader : assistant;
  await json(await claimant(filePath, { status: 'found' }, 'PUT'));
  await json(await claimant(filePath, { status: 'delivered' }, 'PUT'));
  await json(await inside('/operations/handoff/' + ticket.id, { status: 'preparing' }));
  await json(await inside('/operations/handoff/' + ticket.id, { status: 'ready' }));
  assert.equal((await json(await first('/operations'))).handoffs[0].handoff, 'ready');
  assert.equal((await json(await outside('/operations'))).handoffs[0].visit.purpose, 'Document completion');
  assert.equal((await json(await leader('/admissions/notices'))).filter(item => item.title === 'Admissions file request').length, 1);
  assert.equal((await json(await oob('/admissions/notices'))).filter(item => item.title === 'Admissions file request').length, 0);

  const configure = (room, first, last, prefix) => admin('/admissions/configuration/numbering',
    { room, first, last, prefix, reset: 'daily' }, 'PUT');
  // Services & rooms belong to Admin only.
  assert.equal((await office('/admissions/configuration/numbering', { room: 'Room OOB', first: 1, last: 9, prefix: 'X', reset: 'daily' }, 'PUT')).status, 403);
  await json(await configure('Room OOB', 6000, 6000, 'O'));
  const input = { service: 'registrar', education: 'Egyptian Thanaweya Amma', visit: { ...visit, studentId: '00735' }, requestId: randomUUID() };
  assert.equal((await stranger('/operations/walk-ins', input)).status, 403);
  // Room ushers prepare files and reschedule; scanning and walk-ins are for outside ushers.
  const roomAccess = await json(await inside('/operations'));
  assert.deepEqual([roomAccess.canWalkIn, roomAccess.canCheckIn, roomAccess.canEditVisits, roomAccess.canReschedule], [false, false, false, true]);
  assert.equal((await inside('/operations/walk-ins', input)).status, 403);
  assert.equal((await inside('/operations/handoff/' + ticket.id + '/details', { purpose: 'x' }, 'PUT')).status, 403);
  const walkIn = await json(await outside('/operations/walk-ins', input), 201);
  assert.equal(walkIn.label, 'O6000');
  assert.equal((await json(await outside('/operations/walk-ins', input), 201)).id, walkIn.id);
  const transferPath = '/operations/transfers/' + ticket.id;
  assert.equal((await leader(transferPath, { room: 'Room OOB' })).status, 409);
  assert.equal((await json(await applicant('/tickets')))[0].label, 'R001');
  await json(await configure('Room OOB', 6000, 6002, 'O'));
  const transferred = await json(await assistant(transferPath, { room: 'Room OOB' }));
  assert.equal(transferred.label, 'O6001');
  assert.equal(transferred.handoff, 'received');
  assert.equal((await json(await inside('/operations'))).handoffs.length, 0);
  assert.equal((await json(await oob('/operations'))).handoffs.length, 2);
  assert.equal((await fixture.store.read()).tickets[0].numberHistory[0].label, 'R001');

  const next = '/operations/queues/registrar/next';
  const [one, two] = await Promise.all([first(next, { currentId: null }), second(next, { currentId: null })]);
  const labels = [(await json(one)).nowServing, (await json(two)).nowServing];
  assert.deepEqual(labels.sort(), ['O6000', 'O6001']);
  const called = (await fixture.store.read()).tickets.filter(entry => entry.status === 'called');
  assert.equal(new Set(called.map(entry => entry.staffId)).size, 2);
  const calledTicket = called.find(entry => entry.id === ticket.id);
  assert.equal((await leader(transferPath, { room: 'Room 007' })).status, 409);
  const action = '/operations/queues/registrar/entries/' + ticket.id;
  const staff = calledTicket.staffId === 'first' ? first : second;
  const other = calledTicket.staffId === 'first' ? second : first;
  assert.equal((await other(action, { action: 'complete' })).status, 409);
  await json(await staff(action, { action: 'skip' }));
  await json(await staff(action, { action: 'return' }));
  assert.equal((await json(await staff(next, { currentId: null }))).nowServing, 'O6001');
  await json(await staff(action, { action: 'complete' }));

  await json(await leader('/admissions/schedules', { ...schedule, assignments: assignments.slice(1), revision: 2, publish: true }));
  assert.equal((await outside('/operations')).status, 403);
  assert.equal((await outside('/operations/check-in', { code: ticket.token })).status, 403);
});

test('configured online-only service displays instructions and rejects physical reservations', async t => {
  const fixture = await admissionsFixture();
  t.after(() => fixture.close());
  const admin = apiFor(fixture, await fixture.login('admin'));
  const applicant = apiFor(fixture, await fixture.login('applicant'));
  const input = { role: 'applicant', mode: 'online', name: 'Fixture refund', prefix: 'RF',
    location: 'Finance Office', instructions: 'Fixture instructions', onlineUrl: 'https://example.invalid/refund' };
  await json(await admin('/admissions/configuration/services/refund', input, 'PUT'));
  assert.equal((await json(await applicant('/services'))).find(item => item.id === 'refund').mode, 'online');
  assert.equal((await applicant('/services/refund/reservations', { day: fixtureDay, start: '08:30', requestId: randomUUID() })).status, 409);
});

test('service staff cannot export or operate outside their authorized room', async t => {
  const fixture = await admissionsFixture();
  t.after(() => fixture.close());
  const office = apiFor(fixture, await fixture.login('office'));
  const staff = apiFor(fixture, await fixture.login('first'));
  const admin = apiFor(fixture, await fixture.login('admin'));
  await json(await admin('/admissions/configuration/staff-rooms', { accountId: 'first', rooms: ['Room 007'] }, 'PUT'));
  for (const [firstName, education] of [['Visible visitor', 'American'], ['Other room visitor', 'Egyptian Thanaweya Amma']]) {
    await json(await office('/operations/walk-ins', { requestId: randomUUID(), service: 'registrar', education,
      visit: { firstName, purpose: 'Fixture enrollment' } }), 201);
  }
  assert.equal((await staff('/operations/queues/registrar/duty', { active: true, room: 'Room OOB' })).status, 403);
  const operation = await json(await staff('/operations'));
  assert.equal(operation.handoffs.length, 1);
  assert.equal(operation.handoffs[0].name, 'Visible visitor');
  const response = await staff('/operations/reservations.xlsx?from=' + fixtureDay + '&to=' + fixtureDay);
  assert.equal(response.status, 200);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await response.arrayBuffer());
  const cells = workbook.worksheets.flatMap(sheet => sheet.getSheetValues()).flat(Infinity).filter(value => typeof value === 'string');
  assert.ok(cells.includes('Visible visitor'));
  assert.ok(!cells.includes('Other room visitor'));
});
