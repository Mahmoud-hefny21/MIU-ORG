import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { changeMembership, createSeason, createTeam } from '../server/admissions-membership.js';
import { attendanceWorkbook } from '../server/admissions-attendance-report.js';
import { createTask, expectedMembers, grantCoverage, markMyAttendance, operationalCapabilities, requestCorrection,
  reviewCorrection, saveBatch, saveDailyTasks, schedulingOverview } from '../server/admissions-scheduling.js';

const clock = { day: '2026-07-12' };
const admin = { id: 'admin', role: 'admin' };
function createFixture() {
  const state = {};
  const team = createTeam(state, admin, { name: 'Admissions' }, clock);
  const season = createSeason(state, admin, { name: '2026', start: '2026-07-01', end: '2026-09-30' }, clock);
  const scope = { teamId: team.id, seasonId: season.id };
  function add(id, role) {
    const email = id + '@miuegypt.edu.eg';
    const user = { id, email, role: 'student', google_subject: 'verified-' + id };
    const membership = changeMembership(state, admin, { ...scope, email, role, name: 'User ' + id,
      studentId: id, active: true, revision: 0 }, clock);
    return { user, membership };
  }
  const leader = add('001', 'leader');
  const usher = add('002', 'junior');
  const outside = createTask(state, leader.user, { ...scope, name: 'Outside', capability: 'outside' }, clock);
  const inside = createTask(state, leader.user, { ...scope, name: '007', capability: 'room_007' }, clock);
  return { state, scope, leader, usher, outside, inside };
}

test('drafts, schedule revisions, movements, self attendance and coverage obey daily rules', async () => {
  const { state, scope, leader, usher, outside, inside } = createFixture();
  const members = [usher.membership.id, leader.membership.id];
  saveBatch(state, leader.user, { ...scope, name: 'Batch 1', start: clock.day, end: '2026-07-23', members, revision: 0,
    exceptions: [{ day: '2026-07-13', memberId: usher.membership.id, include: false }] }, clock);
  assert.deepEqual(expectedMembers(state.admissions, scope.teamId, scope.seasonId, clock.day), members);
  assert.deepEqual(expectedMembers(state.admissions, scope.teamId, scope.seasonId, '2026-07-13'), [leader.membership.id]);
  const day = clock.day;
  const assignments = members.map(memberId => ({ memberId, taskId: outside.id }));
  const save = (revision, publish, entries = assignments) => saveDailyTasks(state, leader.user,
    { ...scope, day, revision, publish, assignments: entries }, clock);
  save(0, false);
  assert.equal(schedulingOverview(state, usher.user, clock).attendance.length, 0);
  assert.equal(schedulingOverview(state, usher.user, clock).schedules.length, 0);
  assert.equal(operationalCapabilities(state, usher.user, day).size, 0);
  save(1, true);
  assert.equal(save(2, true).revision, 2);
  assert.throws(() => save(1, true), { status: 409 });
  assert.equal(schedulingOverview(state, usher.user, clock).attendance.length, 1);
  assert.deepEqual([...operationalCapabilities(state, usher.user, day)], ['outside']);
  save(2, true, [{ ...assignments[0], taskId: inside.id }, assignments[1]]);
  assert.equal(schedulingOverview(state, usher.user, clock).attendance.length, 1);
  assert.deepEqual([...operationalCapabilities(state, usher.user, day)], ['room_007']);
  markMyAttendance(state, leader.user, scope, clock);
  markMyAttendance(state, leader.user, scope, clock);
  assert.equal(schedulingOverview(state, leader.user, clock).attendance.length, 2);
  save(3, true, []);
  assert.equal(schedulingOverview(state, usher.user, clock).attendance.length, 0);
  assert.equal(operationalCapabilities(state, usher.user, day).size, 0);
  grantCoverage(state, leader.user, { ...scope, memberId: usher.membership.id, capability: 'outside', active: true }, clock);
  assert.equal(schedulingOverview(state, usher.user, clock).attendance.length, 0);
  assert.deepEqual([...operationalCapabilities(state, usher.user, day)], ['outside']);
  assert.equal(operationalCapabilities(state, usher.user, '2026-07-13').size, 0);

  const correction = requestCorrection(state, usher.user, { memberId: usher.membership.id, day, present: true, reason: 'Missing' }, clock);
  assert.throws(() => requestCorrection(state, usher.user, { ...correction }, clock), { status: 409 });
  assert.throws(() => reviewCorrection(state, usher.user, { id: correction.id, status: 'approved' }, clock), { status: 404 });
  reviewCorrection(state, leader.user, { id: correction.id, status: 'approved' }, clock);
  assert.equal(schedulingOverview(state, usher.user, clock).attendance.length, 1);
  assert.equal(schedulingOverview(state, usher.user, { day: '2026-10-01' }).attendance.length, 1);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await attendanceWorkbook(state, leader.user, scope, clock));
  const totals = workbook.getWorksheet('Summary');
  const detail = workbook.getWorksheet('Detailed');
  assert.equal(totals.getCell('A1').fill.fgColor.argb, 'FFA71D2D');
  assert.equal(detail.getCell('A1').fill.fgColor.argb, 'FFA71D2D');
  assert.equal(detail.getCell('E2').numFmt, 'yyyy-mm-dd');
  assert.ok(detail.getCell('E2').value instanceof Date);
  assert.equal(totals.rowCount, 3);
  assert.equal(totals.getCell('C2').value, '001');
  assert.equal(totals.getCell('E2').value, 1);
  assert.equal(totals.getCell('E3').value, 1);
  await assert.rejects(attendanceWorkbook(state, usher.user, scope, clock), { status: 403 });
});
