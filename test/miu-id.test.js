import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { facultyCode, facultyName, formatMiuId, miuIdFromLogin, normalizeMiuId, sameMiuId } from '../src/miu-id.js';
import { customerProfile, saveCustomerProfile } from '../server/customer-profile.js';
import { initialState, reserve } from '../server/queue.js';

test('MIU IDs read as year/ID from logins and typed values', () => {
  assert.deepEqual(miuIdFromLogin({ email: 'Mahmoud2406700@miuegypt.edu.eg' }), { miuId: '2024/06700', firstName: 'Mahmoud' });
  assert.deepEqual(miuIdFromLogin({ username: 'sara2501234' }), { miuId: '2025/01234', firstName: 'Sara' });
  assert.equal(miuIdFromLogin({ email: 'admissions@miuegypt.edu.eg' }), null);
  assert.equal(normalizeMiuId('202406700'), '2024/06700');
  assert.equal(normalizeMiuId('2406700'), '2024/06700');
  for (const typed of [' 2024/06700 ', '2024.06700', '2024-6700', '24 06700', '24/06700', '2024\\06700', '2024 _ 06700']) assert.equal(normalizeMiuId(typed), '2024/06700', typed);
  assert.equal(normalizeMiuId('12-3'), '12-3');
  assert.equal(formatMiuId('23105679'), '23105679');
  assert.ok(sameMiuId('202406700', '2024/06700'));
  assert.ok(!sameMiuId('', ''));
  assert.equal(facultyName('cs'), 'Computer Science');
  assert.equal(facultyName('Pharmacy'), 'Pharmacy (Pharm D)');
  assert.equal(facultyName('Other'), 'Other');
  assert.equal(facultyCode('Pharmacy (Pharm D - Clinical Pharmacy)'), 'PH-CL');
  assert.equal(facultyCode('Other'), 'Other');
});

test('the login pre-fills the ID, a typed ID wins and the details fill the next booking', () => {
  const state = initialState();
  const now = { day: '2026-12-02', minute: 9 * 60 };
  const user = { id: 'u1', role: 'applicant', username: 'Mahmoud2406700', display_name: 'Mahmoud' };
  assert.equal(customerProfile(state, user).studentId, '2024/06700');
  const ticket = reserve(state, user, 'registrar', {
    requestId: randomUUID(), day: now.day, education: 'Egyptian Thanaweya Amma',
    studentId: '2099.99999', secondName: 'Ali', faculty: 'CS', major: 'Software', purpose: 'Inquiry',
  }, now);
  assert.deepEqual(ticket.visit, { firstName: 'Mahmoud', secondName: 'Ali', studentId: '2099/99999', faculty: 'Computer Science', major: 'Software', purpose: 'Inquiry' });
  assert.equal(ticket.name, 'Mahmoud Ali');
  const saved = customerProfile(state, user);
  assert.equal(saved.faculty, 'Computer Science');
  assert.equal(saved.secondName, 'Ali');
  assert.equal(saved.saved, true);
  assert.equal(saved.studentId, '2099/99999');
  assert.equal(saved.education, 'Egyptian Thanaweya Amma');
  assert.equal(saveCustomerProfile(state, user, { major: 'AI' }).education, 'Egyptian Thanaweya Amma');

  const other = { id: 'u2', role: 'applicant', username: 'guest', display_name: 'Guest' };
  assert.throws(() => saveCustomerProfile(state, other, { studentId: '12-3' }), /year\/ID/);
  assert.equal(saveCustomerProfile(state, other, { studentId: '202501234' }).studentId, '2025/01234');
});

test('new applicant usernames follow first name + year + ID', async () => {
  const { createAuth } = await import('../server/auth.js');
  const auth = createAuth({ accounts: [] });
  const password = 'applicant-test-password';
  await assert.rejects(auth.createAccount({ role: 'applicant', name: 'Guest', identifier: 'applicant2026', password }), /mahmoud2406700/);
  assert.equal((await auth.createAccount({ role: 'applicant', name: 'Mahmoud', identifier: 'mahmoud2406700', password })).username, 'mahmoud2406700');
});

test('usher roles read from Excel by key, new label or old label', async () => {
  const { membershipRoleFromText, membershipRoleLabels } = await import('../src/role-labels.js');
  assert.equal(membershipRoleLabels.leader, 'Team Leader');
  for (const [text, key] of [['leader', 'leader'], ['Leader Admission Usher', 'leader'], ['Assistant Team Leader Usher', 'assistant'],
    ['Team Leader Assistant', 'assistant'], ['Team Leader', 'leader'], ['Assistant Leader', 'assistant'], ['Junior Usher', 'junior'], ['Junior', 'junior'], ['Senior Usher ★', 'senior_star'], ['Senior Star', 'senior_star']]) {
    assert.equal(membershipRoleFromText(text), key, text);
  }
});
