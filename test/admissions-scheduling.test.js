import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { changeMembership, createSeason, createTeam } from '../server/admissions-membership.js';
import { attendanceWorkbook } from '../server/admissions-attendance-report.js';
import { createTask, expectedMembers, markHere, taskTools, markPresence, operationalCapabilities, requestCorrection,
  reviewCorrection, saveBackup, saveBatch, saveDailyTasks, schedulingOverview, updateTask } from '../server/admissions-scheduling.js';
import { memberActivity } from '../server/admissions-activity.js';
import { admissionsOverview } from '../server/admissions-membership.js';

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
  const senior = add('003', 'senior');
  const outside = createTask(state, leader.user, { ...scope, name: 'Outside', capability: 'outside' }, clock);
  const inside = createTask(state, leader.user, { ...scope, name: '007', capability: 'room_007' }, clock);
  return { state, scope, leader, usher, senior, outside, inside };
}

test('drafts, schedule revisions, I\'m here attendance, leader marking obey daily rules', async () => {
  const { state, scope, leader, usher, senior, outside, inside } = createFixture();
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
  assert.throws(() => markHere(state, usher.user, scope, clock), { status: 409 });
  save(1, true);
  assert.equal(save(2, true).revision, 2);
  assert.throws(() => save(1, true), { status: 409 });
  // The next day, only people who run the team get the last distribution to repeat.
  const nextDay = '2026-07-13';
  assert.deepEqual(schedulingOverview(state, leader.user, clock, nextDay).lastPublished, [{ ...scope, day, published: assignments }]);
  assert.deepEqual(schedulingOverview(state, usher.user, clock, nextDay).lastPublished, []);
  assert.deepEqual(schedulingOverview(state, leader.user, clock).lastPublished, []);
  // Publishing assigns the task but does not count as attendance.
  assert.equal(schedulingOverview(state, usher.user, clock).attendance.length, 0);
  assert.deepEqual([...operationalCapabilities(state, usher.user, day)], ['scan', 'walk_in', 'desk']);
  const here = markHere(state, usher.user, scope, clock);
  assert.equal(markHere(state, usher.user, scope, clock).at, here.at);
  assert.equal(schedulingOverview(state, usher.user, clock).attendance.length, 1);
  save(2, true, [{ ...assignments[0], taskId: inside.id }, assignments[1]]);
  const [row] = schedulingOverview(state, usher.user, clock).attendance;
  assert.equal(row.sources[0].taskId, inside.id);
  assert.deepEqual([...operationalCapabilities(state, usher.user, day)], ['room_007']);
  markHere(state, leader.user, scope, clock);
  markHere(state, leader.user, scope, clock);
  assert.equal(schedulingOverview(state, leader.user, clock).attendance.length, 2);
  save(3, true, []);
  assert.equal(schedulingOverview(state, usher.user, clock).attendance.length, 1);
  assert.equal(operationalCapabilities(state, usher.user, day).size, 0);
  assert.throws(() => markPresence(state, usher.user, { ...scope, memberId: usher.membership.id, day, present: false }, clock), { status: 403 });
  markPresence(state, leader.user, { ...scope, memberId: usher.membership.id, day, present: false }, clock);
  assert.equal(schedulingOverview(state, usher.user, clock).attendance.length, 0);
  markPresence(state, leader.user, { ...scope, memberId: senior.membership.id, day, present: true }, clock);
  assert.equal(schedulingOverview(state, senior.user, clock).attendance[0].sources[0].markedBy, leader.user.id);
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
  assert.equal(totals.rowCount, 4);
  assert.equal(totals.getCell('C2').value, '001');
  assert.equal(totals.getCell('E2').value, 1);
  assert.equal(totals.getCell('E3').value, 1);
  await assert.rejects(attendanceWorkbook(state, usher.user, scope, clock), { status: 403 });
});

test('a backup runs the day for the chosen dates without roster or planning rights', () => {
  const { state, scope, leader, usher, senior, outside } = createFixture();
  const day = clock.day;
  const publish = (user, revision) => saveDailyTasks(state, user, { ...scope, day, revision, publish: true,
    assignments: [{ memberId: senior.membership.id, taskId: outside.id }] }, clock);
  assert.throws(() => publish(usher.user, 0), { status: 403 });
  assert.throws(() => saveBackup(state, usher.user, { ...scope, memberId: senior.membership.id, start: day, end: day }, clock), { status: 403 });
  assert.throws(() => saveBackup(state, leader.user, { ...scope, memberId: leader.membership.id, start: day, end: day }, clock), { status: 400 });
  const backup = saveBackup(state, leader.user, { ...scope, memberId: usher.membership.id, start: day, end: '2026-07-14' }, clock);
  assert.throws(() => saveBackup(state, leader.user, { ...scope, memberId: usher.membership.id, start: day, end: day }, clock), { status: 409 });
  assert.deepEqual(admissionsOverview(state, usher.user, clock).backupScopes, [scope]);
  publish(usher.user, 0);
  markPresence(state, usher.user, { ...scope, memberId: senior.membership.id, day, present: true }, clock);
  markHere(state, usher.user, scope, clock);
  assert.ok(schedulingOverview(state, usher.user, clock).schedules[0].draft);
  assert.throws(() => saveBatch(state, usher.user, { ...scope, name: 'B', start: day, end: day, members: [], revision: 0 }, clock), { status: 403 });
  assert.throws(() => createTask(state, usher.user, { ...scope, name: 'Runner' }, clock), { status: 403 });
  saveBackup(state, leader.user, { ...scope, id: backup.id }, clock);
  assert.throws(() => publish(usher.user, 1), { status: 403 });
  assert.deepEqual(admissionsOverview(state, usher.user, clock).backupScopes, []);
  assert.equal(schedulingOverview(state, usher.user, { day: '2026-07-15' }).backups.length, 0);
});

test('member activity shows who works and who does not, for the Office only', () => {
  const { state, scope, leader, usher, senior, outside } = createFixture();
  const day = clock.day;
  saveDailyTasks(state, leader.user, { ...scope, day, revision: 0, publish: true, assignments: [
    { memberId: usher.membership.id, taskId: outside.id }, { memberId: senior.membership.id, taskId: outside.id }] }, clock);
  markHere(state, usher.user, scope, clock);
  state.tickets = [{ day, checkedInBy: 'acc-002', preparedBy: 'acc-002' }, { day, walkInBy: 'acc-002' }, { day: '2026-06-01', checkedInBy: 'acc-002' }];
  const accounts = ['001', '002', '003'].map(id => ({ id: 'acc-' + id, email: id + '@miuegypt.edu.eg' }));
  assert.throws(() => memberActivity(state, leader.user, accounts, {}, clock), { status: 403 });
  const activity = memberActivity(state, admin, accounts, {}, clock);
  const byId = Object.fromEntries(activity.members.map(member => [member.studentId, member]));
  assert.equal(activity.from, '2026-06-29');
  assert.deepEqual([byId['002'].assigned, byId['002'].present, byId['002'].missed], [1, 1, 0]);
  assert.deepEqual([byId['002'].checkIns, byId['002'].walkIns, byId['002'].filesReady], [1, 1, 1]);
  assert.deepEqual([byId['003'].assigned, byId['003'].present, byId['003'].missed], [1, 0, 1]);
  assert.equal(activity.members[0].studentId, '002');
  // Summary by task: days given, came and missed, and the work done on each task.
  assert.deepEqual(byId['002'].byTask, [{ task: 'Outside', assigned: 1, came: 1, missed: 0, checkIns: 1, walkIns: 1, filesReady: 1, fileRequests: 0 }]);
  assert.deepEqual(byId['002'].tasks, [{ name: 'Outside', days: 1 }]);
  assert.deepEqual([byId['003'].byTask[0].missed, byId['003'].tasks], [1, []]);
  assert.deepEqual(activity.totals, { members: 3, working: 1, notWorking: 2, missed: 1 });
  // Checking visitors in counts as working even without tapping I'm here.
  state.tickets.push({ id: 'extra', day: clock.day, checkedInBy: 'acc-003' });
  const after = memberActivity(state, admin, accounts, {}, clock);
  const absent = after.members.find(member => member.studentId === '003');
  assert.deepEqual([absent.present, absent.checkIns, absent.worked], [0, 1, true]);
  assert.deepEqual(after.totals, { members: 3, working: 2, notWorking: 1, missed: 1 });
});

test('leaders change a task tool and everyone on the task gets it at once', () => {
  const { state, scope, leader, usher, senior, inside } = createFixture();
  saveDailyTasks(state, leader.user, { ...scope, day: clock.day, revision: 0, publish: true, assignments: [
    { memberId: usher.membership.id, taskId: inside.id }, { memberId: senior.membership.id, taskId: inside.id }] }, clock);
  assert.throws(() => updateTask(state, usher.user, { ...scope, id: inside.id, capability: 'outside' }, clock), { status: 403 });
  assert.throws(() => updateTask(state, leader.user, { ...scope, id: inside.id, capability: 'nowhere' }, clock), { status: 400 });
  assert.throws(() => updateTask(state, leader.user, { ...scope, id: inside.id, name: 'outside' }, clock), { status: 409 });
  updateTask(state, leader.user, { ...scope, id: inside.id, capability: 'outside' }, clock);
  assert.deepEqual([...operationalCapabilities(state, usher.user, clock.day)], ['scan', 'walk_in', 'desk']);
  assert.deepEqual([...operationalCapabilities(state, senior.user, clock.day)], ['scan', 'walk_in', 'desk']);
  // The leader picks exactly the tools a task gives: here walk-ins and Room 007, no scanning.
  updateTask(state, leader.user, { ...scope, id: inside.id, tools: ['walk_in', 'room_007', 'walk_in'] }, clock);
  assert.deepEqual([...operationalCapabilities(state, usher.user, clock.day)], ['walk_in', 'room_007']);
  assert.throws(() => updateTask(state, leader.user, { ...scope, id: inside.id, tools: ['scan', 'nowhere'] }, clock), { status: 400 });
  updateTask(state, leader.user, { ...scope, id: inside.id, tools: [] }, clock);
  assert.equal(operationalCapabilities(state, usher.user, clock.day).size, 0);
  // A task saved with the old single tool keeps what it gave.
  state.admissions.tasks.push({ id: 'old', ...scope, name: 'Old desk', capability: 'outside' });
  assert.deepEqual(taskTools(state.admissions.tasks.at(-1)), ['scan', 'walk_in', 'desk']);
});
