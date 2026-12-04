import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { createApp } from '../server/index.js';
import { hashPassword } from '../server/auth.js';
import { initialState } from '../server/queue.js';

test('admin can download a styled Excel report containing only past reservations for the active data source', async t => {
  const password = 'test-account-password';
  const email = 'tester@miuegypt.edu.eg';
  const password_hash = hashPassword(password);
  const accounts = [
    { id: 'admin', username: 'admin', email, google_subject: 'linked', display_name: 'Test Admin', role: 'admin', password_hash },
    { id: 'applicant', username: 'applicant', display_name: 'Test Applicant', role: 'applicant', password_hash },
  ];
  const state = initialState();
  const baseTicket = { name: '=Test Applicant', start: '08:30', end: '09:00', service: 'registrar', room: 'Room 007',
    education: 'IG', token: 'private-qr-token', status: 'booked' };
  state.tickets = [
    { ...baseTicket, day: '2026-12-03', label: 'R001' },
    { ...baseTicket, day: '2026-12-04', label: 'R002', status: 'completed',
      calledAt: Date.parse('2026-12-04T07:00:00Z'), finishedAt: Date.parse('2026-12-04T07:07:26Z') },
    { ...baseTicket, day: '2026-12-04', label: 'R003' },
    { ...baseTicket, day: '2026-12-05', label: 'R004' },
  ];
  const store = { pool: null, read: async () => structuredClone(state) };
  const app = await createApp({ LOCAL_TEST_ADMIN_EMAIL: email }, { store, accounts, clock: () => ({ day: '2026-12-04', minute: 540 }) });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const request = (path, cookie, body) => fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(cookie && { cookie }), ...(body !== undefined && { origin: 'http://localhost:5173', 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  async function login(username) {
    const response = await request('/session/password', null, { username, password });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  async function readWorkbook(response) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await response.arrayBuffer());
    return workbook;
  }

  const path = '/admin/reservations.xlsx';
  assert.equal((await request(path)).status, 401);
  assert.equal((await request(path, await login('applicant'))).status, 403);
  const admin = await login('admin');
  const report = await request(path, admin);
  assert.match(report.headers.get('content-disposition'), /^attachment; filename="?miu-past-reservations-2026-12-04\.xlsx"?$/);
  const workbook = await readWorkbook(report);
  assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), ['Summary', 'Reservations']);
  const summary = workbook.getWorksheet('Summary');
  assert.equal(summary.getCell('B3').value.toISOString().slice(0, 10), '2026-12-03');
  assert.equal(summary.getCell('B4').value.toISOString().slice(0, 10), '2026-12-04');
  assert.equal(summary.getCell('B5').value, 2);
  assert.equal(summary.getCell('A1').fill.fgColor.argb, 'FFA71D2D');
  const reservations = workbook.getWorksheet('Reservations');
  assert.equal(reservations.rowCount, 3);
  assert.equal(reservations.getCell('D2').value, 'R002');
  assert.equal(reservations.getCell('D3').value, 'R001');
  assert.equal(reservations.getCell('F2').value, '=Test Applicant');
  assert.equal(reservations.getCell('F2').type, ExcelJS.ValueType.String);
  assert.equal(reservations.getCell('B2').numFmt, 'hh:mm');
  assert.equal(reservations.getCell('J1').value, 'Service duration');
  assert.equal(reservations.getCell('J2').numFmt, '[h]:mm:ss');
  assert.equal(reservations.getCell('J2').value.toISOString(), '1899-12-30T00:07:26.000Z');
  assert.equal(reservations.getCell('J3').value, null);
  assert.equal(reservations.views[0].state, 'frozen');
  assert.equal(reservations.autoFilter, 'A1:J3');
  reservations.eachRow(row => assert.ok(!row.values.includes(baseTicket.token)));

  assert.equal((await request('/session/test-role', admin, { role: 'admin' })).status, 200);
  const testReport = await request(path, admin);
  assert.match(testReport.headers.get('content-disposition'), /miu-test-past-reservations/);
  const testWorkbook = await readWorkbook(testReport);
  assert.equal(testWorkbook.getWorksheet('Summary').getCell('B5').value, 0);
  assert.equal(testWorkbook.getWorksheet('Reservations').rowCount, 1);
});
