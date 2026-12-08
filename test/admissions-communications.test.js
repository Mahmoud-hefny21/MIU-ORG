import test from 'node:test';
import assert from 'node:assert/strict';
import { changeMembership, createSeason, createTeam } from '../server/admissions-membership.js';
import { communicationsOverview, markNoticesRead, postAnnouncement, recordEventDay, saveEvent, userNotices } from '../server/admissions-communications.js';
import { createTask, markHere, saveDailyTasks, schedulingOverview } from '../server/admissions-scheduling.js';

test('announcements restrict recipients and event attendance deduplicates and retains details', () => {
  const clock = { day: '2026-07-12' };
  const office = { id: 'office', role: 'admissions_office' };
  const state = {};
  const team = createTeam(state, office, { name: 'Admissions' }, clock);
  const season = createSeason(state, office, { name: 'Summer', start: '2026-07-01', end: '2026-09-30' }, clock);
  const scope = { teamId: team.id, seasonId: season.id };
  function add(id, role) {
    const email = id + '@miuegypt.edu.eg';
    const user = { id, role: 'student', email, google_subject: 'fixture-' + id };
    const member = changeMembership(state, office, { ...scope, name: id, studentId: '00' + id, email, role, active: true, revision: 0 }, clock);
    return { user, member };
  }
  const leader = add('1', 'leader');
  const assistant = add('2', 'assistant');
  const junior = add('3', 'junior');
  const other = { id: '4', role: 'student', email: '4@miuegypt.edu.eg', google_subject: 'fixture-4' };
  const announcement = { title: 'Office update', message: 'Read the instructions.' };
  postAnnouncement(state, office, announcement, clock);
  postAnnouncement(state, office, announcement, clock);
  assert.equal(userNotices(state, leader.user).length, 1);
  assert.equal(userNotices(state, assistant.user).length, 1);
  assert.equal(userNotices(state, junior.user).length, 0);
  postAnnouncement(state, assistant.user, { ...scope, title: 'Team update', message: 'Meet at the tent.' }, clock);
  assert.equal(userNotices(state, junior.user).length, 1);
  markNoticesRead(state, junior.user);
  assert.equal(userNotices(state, junior.user)[0].read, true);
  assert.equal(userNotices(state, other).length, 0);

  const task = createTask(state, leader.user, { ...scope, name: 'Tent' }, clock);
  saveDailyTasks(state, leader.user, { ...scope, day: clock.day, revision: 0, publish: true,
    assignments: [{ memberId: junior.member.id, taskId: task.id }] }, clock);
  markHere(state, junior.user, scope, clock);
  const seasonal = saveEvent(state, office, { ...scope, name: 'Open Campus', location: 'Campus', start: clock.day,
    end: clock.day, participants: [{ memberId: junior.member.id, task: 'Guide' }], revision: 0, published: true }, clock);
  recordEventDay(state, assistant.user, { id: seasonal.id, revision: seasonal.revision, day: clock.day, members: [junior.member.id] }, clock);
  const [row] = schedulingOverview(state, junior.user, clock).attendance;
  assert.equal(row.sources.length, 2);
  assert.equal(row.sources.find(item => item.eventId === seasonal.id).eventTask, 'Guide');

  const outsideSeason = { day: '2026-12-04' };
  const special = saveEvent(state, office, { ...scope, name: 'Open Campus December', location: 'Campus', start: outsideSeason.day,
    end: outsideSeason.day, participants: [{ memberId: junior.member.id, task: 'Welcome visitors' },
      { memberId: assistant.member.id, task: 'Lead' }], revision: 0, published: true }, outsideSeason);
  assert.throws(() => recordEventDay(state, leader.user,
    { id: special.id, revision: special.revision, day: outsideSeason.day, members: [junior.member.id] }, outsideSeason), { status: 403 });
  recordEventDay(state, assistant.user, { id: special.id, revision: special.revision, day: outsideSeason.day, members: [junior.member.id] }, outsideSeason);
  assert.equal(schedulingOverview(state, junior.user, outsideSeason).attendance.length, 2);
  assert.equal(communicationsOverview(state, junior.user, outsideSeason).events.length, 2);
  assert.doesNotMatch(JSON.stringify(communicationsOverview(state, junior.user, outsideSeason)), /recipients|payroll|dailyRate/);
});
