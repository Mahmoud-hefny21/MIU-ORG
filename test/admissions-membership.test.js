import test from 'node:test';
import assert from 'node:assert/strict';
import { admissionsOverview, changeMembership, createSeason, createTeam, currentMemberships } from '../server/admissions-membership.js';

const clock = { day: '2026-07-12' };
const office = { id: 'office', role: 'admissions_office' };
const student = email => ({ id: email, email, role: 'student', google_subject: 'verified' });

function fixture() {
  const state = {};
  const team = createTeam(state, office, { name: 'Admissions' }, clock);
  const other = createTeam(state, office, { name: 'Other team' }, clock);
  const season = createSeason(state, office, { name: '2026', start: '2026-07-01', end: '2026-09-30' }, clock);
  const leader = student('leader@miuegypt.edu.eg');
  changeMembership(state, office, { teamId: team.id, seasonId: season.id, email: leader.email,
    name: 'Leader', studentId: '00001', role: 'leader', active: true, revision: 0 }, clock);
  return { state, leader, other, input: { teamId: team.id, seasonId: season.id,
    email: 'MEMBER@miuegypt.edu.eg', name: 'Member', studentId: '00462', role: 'junior', active: true, revision: 0 } };
}

test('student membership activates only with verification and retains lifecycle history', () => {
  const { state, leader, input } = fixture();
  const member = changeMembership(state, leader, input, clock);
  assert.equal(member.studentId, '00462');
  const user = student(member.email);
  assert.equal(currentMemberships(state, user, clock.day).length, 1);
  assert.equal(currentMemberships(state, { ...user, google_subject: null }, clock.day).length, 0);
  const promoted = changeMembership(state, leader, { ...member, role: 'senior' }, clock);
  assert.throws(() => changeMembership(state, leader, { ...member, active: false }, clock), { status: 409 });
  const removed = changeMembership(state, leader, { ...promoted, active: false }, clock);
  assert.equal(currentMemberships(state, user, clock.day).length, 0);
  const reinstated = changeMembership(state, leader, { ...removed, active: true }, clock);
  assert.equal(reinstated.id, member.id);
  assert.equal(reinstated.joinedOn, member.joinedOn);
  assert.equal(currentMemberships(state, user, '2026-10-01').length, 0);
  assert.deepEqual(state.admissions.audit.slice(-4).map(entry => entry.after.active), [true, true, false, true]);
});

test('team leaders can neither appoint managers nor manage a different team', () => {
  const { state, leader, input, other } = fixture();
  assert.throws(() => changeMembership(state, leader, { ...input, role: 'assistant' }, clock), { status: 403 });
  assert.throws(() => changeMembership(state, leader, { ...input, teamId: other.id }, clock), { status: 403 });
  assert.equal(admissionsOverview(state, leader, clock).teams.length, 1);
  const member = changeMembership(state, leader, input, clock);
  assert.equal(admissionsOverview(state, student(member.email), clock).memberships.length, 1);
  const seniorStar = changeMembership(state, leader, { ...member, role: 'senior_star' }, clock);
  assert.equal(seniorStar.id, member.id);
  assert.throws(() => changeMembership(state, leader, { ...seniorStar, role: 'assistant' }, clock), { status: 403 });
  assert.equal(changeMembership(state, office, { ...seniorStar, role: 'assistant' }, clock).role, 'assistant');
  assert.throws(() => admissionsOverview(state, student('outsider@miuegypt.edu.eg'), clock), { status: 403 });
  assert.throws(() => changeMembership(state, office, { ...input, email: 'other@miuegypt.edu.eg' }, clock), { status: 409 });
  // The role list offers only "Senior Usher"; saving a starred senior with it must not remove the star.
  const fresh = fixture();
  const star = changeMembership(fresh.state, fresh.leader, { ...fresh.input, role: 'senior_star' }, clock);
  const kept = changeMembership(fresh.state, fresh.leader, { ...star, role: 'senior', name: 'Renamed' }, clock);
  assert.equal(kept.role, 'senior_star');
  assert.equal(changeMembership(fresh.state, fresh.leader, { ...kept, role: 'junior' }, clock).role, 'junior');
});

test('membership import validates rows, stages removals and safely repeats', async () => {
  const { previewMembershipImport, confirmMembershipImport, membershipTemplate } = await import('../server/admissions-import.js');
  const { state, leader, input } = fixture();
  const { teamId, seasonId } = input;
  const row = [input.name, input.email, input.studentId, 'Pharmacy', 'Clinical', '+20 1000000000', 'Junior', 'Admissions', '2026', 'Active'];
  const request = { teamId, seasonId, rows: [row] };
  const preview = previewMembershipImport(state, leader, request, clock, []);
  assert.equal(preview.changes[0].action, 'Add');
  assert.equal(state.admissions.memberships.length, 1);
  assert.throws(() => confirmMembershipImport(state, leader, { previewId: preview.previewId }, clock, []), { status: 409 });
  assert.equal(confirmMembershipImport(state, leader, { previewId: preview.previewId, confirm: true }, clock, []).changed, 1);
  const again = previewMembershipImport(state, leader, request, clock, []);
  assert.equal(again.changes[0].action, 'Unchanged');
  assert.equal(confirmMembershipImport(state, leader, { previewId: again.previewId, confirm: true }, clock, []).changed, 0);
  const remove = previewMembershipImport(state, leader, { ...request, rows: [[...row.slice(0, -1), 'Removed']] }, clock, []);
  assert.equal(remove.changes[0].action, 'Remove');
  assert.equal(state.admissions.memberships.find(member => member.studentId === '00462').active, true);
  confirmMembershipImport(state, leader, { previewId: remove.previewId, confirm: true }, clock, []);
  assert.equal(state.admissions.memberships.find(member => member.studentId === '00462').active, false);
  const duplicate = previewMembershipImport(state, leader, { ...request, rows: [row, row] }, clock, []);
  assert.equal(duplicate.errors[0].row, 3);
  assert.equal(duplicate.previewId, undefined);
  const excel = (await import('exceljs')).default;
  const workbook = new excel.Workbook();
  await workbook.xlsx.load(await membershipTemplate());
  const sheet = workbook.getWorksheet('Members');
  assert.equal(sheet.getColumn('C').numFmt, '@');
  assert.equal(sheet.getColumn('F').numFmt, '@');
  assert.equal(sheet.getCell('A1').fill.fgColor.argb, 'FFA71D2D');
  assert.equal(sheet.views[0].ySplit, 1);
  assert.equal(sheet.rowCount, 1);
});

test('annual roster renewal increments senior stars once and removes omitted ordinary members after confirmation', async () => {
  const { previewMembershipImport, confirmMembershipImport, membershipTemplate } = await import('../server/admissions-import.js');
  const { state, leader, input } = fixture();
  const { teamId, seasonId } = input;
  const senior = changeMembership(state, leader, { ...input, role: 'senior' }, clock);
  const omitted = changeMembership(state, leader, { ...input, email: 'other@miuegypt.edu.eg', studentId: '00555' }, clock);
  const row = [input.name, input.email, input.studentId, '', '', '', 'Senior', '4'];
  const request = { teamId, seasonId, rows: [row], renewalYear: 2026 };
  const preview = previewMembershipImport(state, leader, request, clock, []);
  assert.equal(state.admissions.memberships.find(member => member.id === omitted.id).active, true);
  assert.equal(preview.changes.filter(item => item.action.startsWith('Remove')).length, 1);
  confirmMembershipImport(state, leader, { previewId: preview.previewId, confirm: true }, clock, []);
  const repeat = previewMembershipImport(state, leader, request, clock, []);
  confirmMembershipImport(state, leader, { previewId: repeat.previewId, confirm: true }, clock, []);
  const renewed = state.admissions.memberships.find(member => member.id === senior.id);
  assert.equal(renewed.role, 'senior_star');
  assert.equal(renewed.starCount, 1);
  assert.equal(renewed.studyYear, '4');
  assert.equal(state.admissions.memberships.find(member => member.id === omitted.id).active, false);
  assert.equal(currentMemberships(state, leader, clock.day)[0].role, 'leader');

  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await membershipTemplate(state, leader, { teamId, seasonId }, clock));
  const sheet = workbook.getWorksheet('Members');
  assert.equal(sheet.rowCount, 3);
  assert.equal(sheet.getCell('C3').value, '00462');
  assert.equal(sheet.getCell('L3').value, 1);
});
