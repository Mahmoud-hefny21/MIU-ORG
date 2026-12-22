import { randomUUID } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { admissionsFixture, fixtureClock, fixtureDay } from '../scripts/admissions-test-fixture.js';

const key = 'test-only-admission-portal-key-000000';
const booking = { status: 'confirmed', applicantNumber: '2700123', name: 'Ahmed Ali', faculty: 'Computer Science',
  testType: 'English Placement Test', date: fixtureDay, time: '10:00', room: 'Room 5066' };

async function setup(t) {
  const now = fixtureClock();
  const fixture = await admissionsFixture(0, { clock: () => ({ ...now }), env: { ADMISSION_PORTAL_KEY: key } });
  t.after(() => fixture.close());
  const portal = (method, path, body, authorization = 'Bearer ' + key) => fetch(fixture.url + '/api/portal' + path, {
    method, headers: { authorization, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const link = async (number = 'B1') => (await json(await portal('POST', '/sign-in-links', { bookingNumber: number }), 201)).url.split('#')[1];
  const open = token => fixture.request('/session/portal', { body: { token } });
  const as = cookie => (path, body, method) => fixture.request(path, { cookie, body, method });
  const signIn = async number => as((await open(await link(number))).headers.get('set-cookie').split(';')[0]);
  const user = async name => as(await fixture.login(name));
  return { fixture, now, portal, link, open, signIn, user };
}

async function json(response, status = 200) {
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return body;
}

test('the portal needs its key and is off without one', async t => {
  const { portal } = await setup(t);
  assert.equal((await portal('PUT', '/bookings/B1', booking, 'Bearer wrong')).status, 401);
  assert.equal((await portal('PUT', '/bookings/B1', booking, '')).status, 401);
  assert.equal((await portal('PUT', '/bookings/B1', { ...booking, date: '2026-02-31' })).status, 400);
  const off = await admissionsFixture();
  t.after(() => off.close());
  assert.notEqual((await fetch(off.url + '/api/portal/bookings/B1', { method: 'PUT', body: '{}' })).status, 200);
});

test('a repeated confirmation keeps one ticket and a booking number stays with its applicant', async t => {
  const { portal, signIn } = await setup(t);
  await Promise.all([1, 2].map(async () => json(await portal('PUT', '/bookings/B1', booking))));
  assert.equal((await portal('PUT', '/bookings/B1', { ...booking, applicantNumber: '999' })).status, 409);
  await json(await portal('PUT', '/bookings/B2', { ...booking, testType: 'Engineering Aptitude Test', time: '12:00' }));
  const applicant = await signIn('B1');
  const tickets = await json(await applicant('/tickets'));
  assert.deepEqual(tickets.map(ticket => ticket.start).sort(), ['10:00', '12:00']);
  assert.equal(tickets[0].studentId, undefined);
  const { user } = await json(await applicant('/session'));
  assert.equal(user.miuId, undefined);
  assert.equal(user.decision, 'pending');
});

test('a sign-in link works once and expires', async t => {
  const { fixture, portal, link, open } = await setup(t);
  await json(await portal('PUT', '/bookings/B1', booking));
  const token = await link();
  const results = await Promise.all([open(token), open(token)]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 401]);
  const late = await link();
  await fixture.store.change(state => { for (const item of state.portalLinks) item.expiresAt = 1; });
  assert.equal((await open(late)).status, 401);
});

test('Registrar and Tuition Payment open only after acceptance', async t => {
  const { portal, open, signIn, user } = await setup(t);
  await json(await portal('PUT', '/bookings/B1', booking));
  const applicant = await signIn('B1');
  const services = async call => (await json(await call('/services'))).map(service => service.id);
  const visit = { requestId: randomUUID(), day: fixtureDay, education: 'American', purpose: 'Documents' };
  assert.deepEqual(await services(applicant), []);
  assert.equal((await applicant('/services/registrar')).status, 403);
  const visitLink = { bookingNumber: 'B1', page: 'visit' };
  assert.equal((await portal('POST', '/sign-in-links', visitLink)).status, 409);
  assert.equal((await portal('POST', '/sign-in-links', { ...visitLink, page: '//evil.example' })).status, 400);
  assert.equal((await applicant('/services/registrar/reservations', visit)).status, 403);
  assert.equal((await applicant('/services/placement/reservations', visit)).status, 403);
  await json(await portal('PUT', '/applicants/2700123/decision', { decision: 'documents_pending' }));
  assert.deepEqual(await services(applicant), []);
  assert.equal((await portal('POST', '/sign-in-links', visitLink)).status, 409);
  await json(await portal('PUT', '/applicants/2700123/decision', { decision: 'accepted' }));
  const { url } = await json(await portal('POST', '/sign-in-links', visitLink), 201);
  assert.equal((await json(await open(url.split('#')[1]))).path, '/services/registrar/book');
  assert.deepEqual(await services(applicant), ['registrar', 'finance']);
  await json(await applicant('/services/registrar/reservations', visit), 201);
  assert.deepEqual(await services(await user('applicant')), ['registrar', 'finance']);
});

test('test changes come only from the portal and retire the old QR', async t => {
  const { portal, signIn, user } = await setup(t);
  await json(await portal('PUT', '/bookings/B1', booking));
  const applicant = await signIn('B1');
  const staff = await user('admin');
  const [original] = await json(await applicant('/tickets'));
  const target = { day: original.day, start: original.start };
  assert.equal((await applicant('/tickets/' + original.id + '/cancel', target)).status, 409);
  await json(await portal('PUT', '/bookings/B1', { ...booking, date: '2026-07-20' }));
  const [moved] = await json(await applicant('/tickets'));
  assert.equal(moved.id, original.id);
  assert.equal(moved.day, '2026-07-20');
  assert.equal((await staff('/operations/lookup', { code: original.token })).status, 404);
  await json(await portal('PUT', '/bookings/B1', { status: 'cancelled', applicantNumber: '2700123' }));
  assert.equal((await applicant('/tickets/' + original.id + '/restore', {})).status, 409);
  assert.equal((await applicant('/tickets/' + original.id + '/qr')).status, 409);
});

test('ushers check in an afternoon test, and a started test needs late admission', async t => {
  const { now, portal, signIn, user } = await setup(t);
  await json(await portal('PUT', '/bookings/B1', { ...booking, time: '16:30' }));
  await json(await portal('PUT', '/bookings/B2', { ...booking, applicantNumber: '2700124', time: '15:30' }));
  const staff = await user('admin');
  const [first] = await json(await (await signIn('B1'))('/tickets'));
  const [second] = await json(await (await signIn('B2'))('/tickets'));
  now.minute = 16 * 60;
  const seen = await json(await staff('/operations/lookup', { code: first.token }));
  assert.deepEqual([seen.test.type, seen.start, seen.isLate], [booking.testType, '16:30', false]);
  await json(await staff('/operations/check-in', { code: first.token }));
  assert.equal((await staff('/operations/check-in', { code: second.token })).status, 409);
  await json(await staff('/operations/check-in', { code: second.token, admitLate: true }));
  assert.equal((await portal('PUT', '/bookings/B1', { ...booking, date: '2026-07-20' })).status, 409);
});

test('a sign-in link needs a booking number and never opens an ordinary account', async t => {
  const { portal, user } = await setup(t);
  const ordinary = await user('applicant');
  await json(await ordinary('/services/finance/reservations', { requestId: randomUUID(), day: fixtureDay }), 201);
  for (const body of [{}, { bookingNumber: null }, { booking_number: 'B1' }]) assert.equal((await portal('POST', '/sign-in-links', body)).status, 400);
  assert.equal((await portal('POST', '/sign-in-links', { bookingNumber: 'B9' })).status, 404);
});

test('name corrections reach the ticket and a repeat after check-in changes nothing', async t => {
  const { portal, signIn, user } = await setup(t);
  await json(await portal('PUT', '/bookings/B1', booking));
  await json(await portal('PUT', '/bookings/B1', { ...booking, name: 'Ahmed Samir', testType: 'Engineering Aptitude Test' }));
  const applicant = await signIn('B1');
  const [ticket] = await json(await applicant('/tickets'));
  assert.deepEqual([ticket.visit.secondName, ticket.visit.purpose], ['Samir', 'Engineering Aptitude Test']);
  await json(await (await user('admin'))('/operations/check-in', { code: ticket.token }));
  await json(await portal('PUT', '/bookings/B1', booking));
  assert.equal((await json(await applicant('/tickets')))[0].status, 'checked_in');
});

test('data saved before placement tests existed still loads', async t => {
  const { fixture, user, portal, signIn } = await setup(t);
  await fixture.store.change(state => { delete state.settings.placement; delete state.activeStaff.placement; });
  const admin = await user('admin');
  for (const path of ['/admin/overview', '/operations', '/admissions', '/admissions/configuration']) await json(await admin(path));
  assert.equal((await admin('/operations/reservations.xlsx')).status, 200);
  await json(await portal('PUT', '/bookings/B1', booking));
  await json(await (await signIn('B1'))('/tickets'));
});
