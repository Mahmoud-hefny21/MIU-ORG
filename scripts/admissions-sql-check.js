import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createSqlServerStore } from '../server/sql-server.js';
import { changeMembership, createSeason, createTeam } from '../server/admissions-membership.js';
import { createTask, saveDailyTasks } from '../server/admissions-scheduling.js';

const settings = JSON.parse(process.env.MIU_ADMISSIONS_SQL_TEST_CONFIG ?? '{}');
if (!['localhost', '127.0.0.1'].includes(settings.server) || !/^miu_admissions_test_[a-f0-9]+$/.test(settings.database ?? '')) {
  throw new Error('Use an isolated local SQL Server database named miu_admissions_test_<hex>.');
}
const first = await createSqlServerStore(settings);
let second;
try {
  second = await createSqlServerStore(settings);
  const office = { id: 'test-office', role: 'admissions_office' };
  const clock = { day: '2026-07-12' };
  const team = await first.change(state => createTeam(state, office, { name: 'Test team' }, clock));
  const season = await first.change(state => createSeason(state, office, { name: 'Test season', start: '2026-07-01', end: '2026-09-30' }, clock));
  const scope = { teamId: team.id, seasonId: season.id };
  const member = await first.change(state => changeMembership(state, office, { ...scope, name: 'Test member',
    email: 'fixture@miuegypt.edu.eg', studentId: '00002', role: 'junior', active: true, revision: 0 }, clock));
  const task = await first.change(state => createTask(state, office, { ...scope, name: 'Outside', capability: 'outside' }, clock));
  const schedule = { ...scope, day: clock.day, revision: 0, publish: true, assignments: [{ memberId: member.id, taskId: task.id }] };
  const started = performance.now();
  const results = await Promise.allSettled([first, second].map(store => store.change(state => saveDailyTasks(state, office, schedule, clock))));
  const concurrentMs = performance.now() - started;
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.status, 409);
  const previous = await first.read();
  assert.equal(Object.keys(previous.admissions.attendance).length, 1);
  assert.equal(previous.admissions.memberships[0].studentId, '00002');
  await assert.rejects(second.change(state => {
    state.admissions.schedules.length = 0;
    throw new Error('intentional rollback');
  }), /intentional rollback/);
  assert.deepEqual(await second.read(), previous);
  const timings = [];
  for (let index = 0; index < 25; index++) {
    const start = performance.now();
    await second.read();
    timings.push(performance.now() - start);
  }
  timings.sort((a, b) => a - b);
  console.log('SQL Server transaction check passed. Two concurrent publishes settled in ' + concurrentMs.toFixed(1) +
    ' ms. Across 25 fixture reads, median ' + timings[12].toFixed(1) + ' ms and p95 ' + timings[23].toFixed(1) + ' ms.');
} finally {
  await Promise.all([first.pool.end(), second?.pool.end()]);
}
