import { randomUUID } from 'node:crypto';
import { admissionsData, canManageTeam, canReadTeamReports, canOverseeAdmissions, currentMemberships, recordAdmissionsChange, validDay, verifiedStudentEmail } from './admissions-membership.js';
import { requireCondition } from './queue.js';
import { serviceCatalog, serviceRooms } from './service-catalog.js';

const defaultWeekdays = [0, 1, 2, 3, 4];
export const taskCapabilities = ['outside', 'room_007', 'room_oob'];

function configuredCapabilities(state) {
  return [...new Set([...taskCapabilities, ...Object.entries(serviceCatalog(state)).flatMap(([key, service]) =>
    serviceRooms(key, service).map(room => 'room:' + room))])];
}

function scope(state, user, input, clock) {
  const { teamId, seasonId } = input;
  requireCondition(canManageTeam(state, user, teamId, seasonId, clock.day), 'Team management access required.', 403);
  const data = admissionsData(state);
  const season = data.seasons.find(item => item.id === seasonId);
  requireCondition(season && data.teams.some(team => team.id === teamId), 'Select an existing team and season.', 404);
  return { data, season, teamId, seasonId };
}

function nameOf(value) {
  requireCondition(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 100, 'Enter a name up to 100 characters.');
  return value.trim();
}

function matching(item, teamId, seasonId) {
  return item.teamId === teamId && item.seasonId === seasonId;
}

function validMembers(data, teamId, seasonId, ids) {
  requireCondition(Array.isArray(ids) && ids.length <= 250 && new Set(ids).size === ids.length, 'Choose distinct team members.');
  const allowed = new Set(data.memberships.filter(member => member.active && matching(member, teamId, seasonId)).map(member => member.id));
  requireCondition(ids.every(id => allowed.has(id)), 'Only active members of the selected team are eligible.');
}

export function saveBatch(state, user, input, clock) {
  const { data, season, teamId, seasonId } = scope(state, user, input, clock);
  const { start, end, members, exceptions = [], weekdays = defaultWeekdays, workStart = '08:30', workEnd = '16:00' } = input;
  requireCondition(validDay(start) && validDay(end) && start >= season.start && end <= season.end && start <= end,
    'Choose batch dates within the season.');
  requireCondition(Array.isArray(weekdays) && weekdays.length && new Set(weekdays).size === weekdays.length &&
    weekdays.every(day => Number.isInteger(day) && day >= 0 && day <= 6), 'Choose valid working days.');
  const time = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
  requireCondition(typeof workStart === 'string' && typeof workEnd === 'string' && time.test(workStart) && time.test(workEnd) &&
    workStart < workEnd, 'Choose valid working hours.');
  validMembers(data, teamId, seasonId, members);
  requireCondition(Array.isArray(exceptions) && exceptions.length <= 250, 'Choose up to 250 batch exceptions.');
  const seen = new Set();
  const normalized = exceptions.map(exception => {
    const { day, memberId = null, include } = exception ?? {};
    requireCondition(validDay(day) && day >= start && day <= end && typeof include === 'boolean' &&
      (memberId !== null || !include), 'Enter a valid one-day exception.');
    if (memberId !== null) validMembers(data, teamId, seasonId, [memberId]);
    const key = day + ':' + memberId;
    requireCondition(!seen.has(key), 'This day has a duplicate exception.');
    seen.add(key);
    return { day, memberId, include };
  });
  const batches = data.batches ??= [];
  const previous = input.id ? batches.find(item => item.id === input.id && matching(item, teamId, seasonId)) : null;
  requireCondition(!input.id || previous, 'Batch not found.', 404);
  requireCondition((previous?.revision ?? 0) === input.revision, 'Batch changed. Reload and try again.', 409);
  const batch = { id: previous?.id ?? randomUUID(), teamId, seasonId, name: nameOf(input.name),
    start, end, members, weekdays, workStart, workEnd, exceptions: normalized, revision: input.revision + 1 };
  if (previous) batches[batches.indexOf(previous)] = batch;
  else batches.push(batch);
  return recordAdmissionsChange(state, user, clock, 'batch.saved', previous, batch);
}

export function expectedMembers(data, teamId, seasonId, day) {
  const result = new Set();
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  for (const batch of data.batches ?? []) {
    if (!matching(batch, teamId, seasonId) || day < batch.start || day > batch.end) continue;
    const exceptions = batch.exceptions.filter(exception => exception.day === day);
    const expected = new Set(batch.weekdays.includes(weekday) && !exceptions.some(exception => !exception.memberId) ? batch.members : []);
    for (const { memberId, include } of exceptions) {
      if (include) expected.add(memberId);
      else expected.delete(memberId);
    }
    for (const id of expected) result.add(id);
  }
  return [...result].filter(id => data.memberships.some(member => member.id === id && member.active));
}

export function createTask(state, user, input, clock) {
  const { data, teamId, seasonId } = scope(state, user, input, clock);
  const name = nameOf(input.name);
  const capability = input.capability || null;
  requireCondition(!capability || configuredCapabilities(state).includes(capability), 'Select a valid operational tool.');
  const tasks = data.tasks ??= [];
  requireCondition(!tasks.some(task => matching(task, teamId, seasonId) && task.name.toLowerCase() === name.toLowerCase()),
    'This task already exists.', 409);
  const task = { id: randomUUID(), teamId, seasonId, name, capability };
  tasks.push(task);
  return recordAdmissionsChange(state, user, clock, 'task.created', null, task);
}

function attendanceKey(email, day) {
  return email + ':' + day;
}

function setAttendance(data, member, day, source, value) {
  const rows = data.attendance ??= {};
  const key = attendanceKey(member.email, day);
  const previous = rows[key];
  if (!previous && !value) return;
  const row = { email: member.email, day, sources: { ...previous?.sources }, corrections: { ...previous?.corrections } };
  if (value) row.sources[source] = value;
  else delete row.sources[source];
  rows[key] = row;
}

export function setEventAttendance(data, member, day, event, task) {
  setAttendance(data, member, day, 'event:' + event.id, task === null ? null : {
    teamId: event.teamId, seasonId: event.seasonId, memberId: member.id, eventId: event.id, eventTask: task,
  });
}

export function saveDailyTasks(state, user, input, clock) {
  const { data, season, teamId, seasonId } = scope(state, user, input, clock);
  const { day, publish, assignments } = input;
  requireCondition(validDay(day) && day >= season.start && day <= season.end && typeof publish === 'boolean',
    'Choose a day within the season and a publication state.');
  requireCondition(!publish || day <= clock.day, 'Publish attendance on or after the work date.');
  requireCondition(Array.isArray(assignments) && assignments.length <= 250 &&
    assignments.every(item => item && typeof item === 'object'), 'Choose valid daily assignments.');
  validMembers(data, teamId, seasonId, assignments.map(item => item.memberId));
  const tasks = new Map((data.tasks ?? []).filter(task => matching(task, teamId, seasonId)).map(task => [task.id, task]));
  requireCondition(assignments.every(item => tasks.has(item.taskId)), 'Choose tasks for this team and season.');
  const schedules = data.schedules ??= [];
  const previous = schedules.find(item => matching(item, teamId, seasonId) && item.day === day);
  requireCondition((previous?.revision ?? 0) === input.revision, 'Schedule changed. Reload and try again.', 409);
  const clean = assignments.map(({ memberId, taskId }) => ({ memberId, taskId }));
  const unchanged = existing => existing && existing.length === clean.length && existing.every((item, index) =>
    item.memberId === clean[index].memberId && item.taskId === clean[index].taskId);
  if (previous && unchanged(previous.draft) && (!publish || unchanged(previous.published))) return previous;
  const schedule = { id: previous?.id ?? randomUUID(), teamId, seasonId, day, draft: clean, revision: input.revision + 1,
    published: publish ? clean : previous?.published ?? null };
  if (publish) {
    const members = new Map(data.memberships.map(member => [member.id, member]));
    const updated = new Set(clean.map(assignment => assignment.memberId));
    for (const assignment of previous?.published ?? []) {
      if (!updated.has(assignment.memberId)) setAttendance(data, members.get(assignment.memberId), day, schedule.id, null);
    }
    for (const { memberId, taskId } of clean) {
      setAttendance(data, members.get(memberId), day, schedule.id, { teamId, seasonId, memberId, taskId });
    }
  }
  if (previous) schedules[schedules.indexOf(previous)] = schedule;
  else schedules.push(schedule);
  return recordAdmissionsChange(state, user, clock, publish ? 'schedule.published' : 'schedule.draft', previous, schedule);
}

export function markMyAttendance(state, user, input, clock) {
  const { data, teamId, seasonId } = scope(state, user, input, clock);
  const member = currentMemberships(state, user, clock.day).find(item => matching(item, teamId, seasonId));
  requireCondition(member, 'Only current team leaders and assistants may mark their own attendance.', 403);
  const source = 'self:' + member.id;
  const previous = data.attendance?.[attendanceKey(member.email, clock.day)];
  if (previous?.sources[source]) return { day: clock.day };
  setAttendance(data, member, clock.day, source, { teamId, seasonId, memberId: member.id, taskId: null });
  return recordAdmissionsChange(state, user, clock, 'attendance.self', null, { memberId: member.id, day: clock.day });
}

export function grantCoverage(state, user, input, clock) {
  const { data, teamId, seasonId } = scope(state, user, input, clock);
  const { memberId, capability, active } = input;
  validMembers(data, teamId, seasonId, [memberId]);
  requireCondition(configuredCapabilities(state).includes(capability) && typeof active === 'boolean', 'Choose a valid coverage tool and status.');
  const grants = data.coverage ??= [];
  const previous = grants.find(grant => grant.memberId === memberId && grant.capability === capability && grant.day === clock.day);
  const grant = { teamId, seasonId, memberId, capability, day: clock.day, active };
  if (previous) grants[grants.indexOf(previous)] = grant;
  else grants.push(grant);
  return recordAdmissionsChange(state, user, clock, 'coverage.changed', previous ?? null, grant);
}

export function operationalCapabilities(state, user, day) {
  const data = admissionsData(state);
  const memberships = currentMemberships(state, user, day);
  const ids = new Set(memberships.map(member => member.id));
  const result = new Set();
  if (!ids.size) return result;
  const tasks = new Map((data.tasks ?? []).map(task => [task.id, task.capability]));
  for (const schedule of data.schedules ?? []) {
    if (schedule.day !== day) continue;
    for (const assignment of schedule.published ?? []) {
      const capability = tasks.get(assignment.taskId);
      if (ids.has(assignment.memberId) && capability) result.add(capability);
    }
  }
  for (const grant of data.coverage ?? []) {
    if (grant.day === day && grant.active && ids.has(grant.memberId)) result.add(grant.capability);
  }
  return result;
}

export function attendanceSources(row) {
  const corrections = row.corrections ?? {};
  return [...Object.values(row.sources).filter(source => corrections[source.memberId]?.present !== false),
    ...Object.values(corrections).filter(source => source.present === true)];
}

export function requestCorrection(state, user, input, clock) {
  const data = admissionsData(state);
  const email = verifiedStudentEmail(user);
  requireCondition(email, 'Verified student access required.', 403);
  const member = data.memberships.find(item => item.id === input.memberId && item.email === email);
  const season = data.seasons.find(item => item.id === member?.seasonId);
  requireCondition(member && season, 'Membership not found.', 404);
  requireCondition(validDay(input.day) && input.day >= season.start && input.day <= season.end && input.day <= clock.day &&
    typeof input.present === 'boolean', 'Choose a valid attendance date and correction.');
  const reason = nameOf(input.reason);
  const supporting = input.supporting ?? '';
  requireCondition(typeof supporting === 'string' && supporting.length <= 500, 'Limit supporting details to 500 characters.');
  const corrections = data.corrections ??= [];
  requireCondition(!corrections.some(item => item.email === member.email && item.day === input.day && item.status === 'pending'),
    'A request for this date is already pending.', 409);
  const correction = { id: randomUUID(), memberId: member.id, email: member.email, teamId: member.teamId,
    seasonId: member.seasonId, day: input.day, reason, supporting, present: input.present, status: 'pending' };
  corrections.push(correction);
  return recordAdmissionsChange(state, user, clock, 'attendance.correction.requested', null, correction);
}

export function reviewCorrection(state, user, input, clock) {
  const data = admissionsData(state);
  const correction = data.corrections?.find(item => item.id === input.id);
  requireCondition(correction && canManageTeam(state, user, correction.teamId, correction.seasonId, clock.day),
    'Correction request not found.', 404);
  requireCondition(correction.status === 'pending' && ['approved', 'rejected'].includes(input.status),
    'Choose a valid decision for a pending correction.', 409);
  if (input.status === 'approved') {
    const { email, day, memberId, teamId, seasonId, present } = correction;
    const key = attendanceKey(email, day);
    const attendance = data.attendance ??= {};
    const previous = attendance[key] ?? { email, day, sources: {}, corrections: {} };
    const next = { ...previous, corrections: { ...previous.corrections, [memberId]: { memberId, teamId, seasonId, present, taskId: null } } };
    attendance[key] = next;
    recordAdmissionsChange(state, user, clock, 'attendance.corrected', previous, next);
  }
  const next = { ...correction, status: input.status };
  data.corrections[data.corrections.indexOf(correction)] = next;
  return recordAdmissionsChange(state, user, clock, 'attendance.correction.reviewed', correction, next);
}

export function schedulingOverview(state, user, clock, day = clock.day) {
  const data = admissionsData(state);
  requireCondition(validDay(day), 'Choose a valid date.');
  const own = currentMemberships(state, user, clock.day);
  const email = verifiedStudentEmail(user);
  const memberships = data.memberships.filter(member => member.email === email);
  requireCondition(canOverseeAdmissions(user) || memberships.length, 'Admissions membership required.', 403);
  const manage = item => canManageTeam(state, user, item.teamId, item.seasonId, clock.day);
  const visible = item => manage(item) || own.some(member => matching(member, item.teamId, item.seasonId));
  const reportable = item => canReadTeamReports(state, user, item.teamId, clock.day);
  const attendance = Object.values(data.attendance ?? {}).flatMap(row => {
    const sources = attendanceSources(row).filter(source => row.email === email || manage(source));
    return sources.length ? [{ day: row.day, email: row.email, sources }] : [];
  });
  const tasks = (data.tasks ?? []).filter(task => visible(task) || reportable(task) ||
    attendance.some(row => row.sources.some(source => source.taskId === task.id)));
  return {
    day, today: clock.day, own: memberships.map(member => ({ ...member, seasonName: data.seasons.find(season => season.id === member.seasonId)?.name })), tasks, attendance,
    capabilities: configuredCapabilities(state),
    events: (data.events ?? []).filter(event => visible(event) || reportable(event) || attendance.some(row => row.sources.some(source => source.eventId === event.id)))
      .map(({ id, name, teamId, seasonId }) => ({ id, name, teamId, seasonId })),
    corrections: (data.corrections ?? []).filter(item => item.email === email || manage(item)),
    batches: (data.batches ?? []).filter(item => visible(item) || reportable(item)).map(batch => reportable(batch) ? batch : {
      ...batch, members: batch.members.filter(id => own.some(member => member.id === id)),
      exceptions: batch.exceptions.filter(exception => !exception.memberId || own.some(member => member.id === exception.memberId)),
    }),
    schedules: (data.schedules ?? []).filter(schedule => schedule.day === day && (visible(schedule) || reportable(schedule)) && (manage(schedule) || schedule.published))
      .map(schedule => manage(schedule) ? schedule : { ...schedule, draft: null }),
    expected: data.teams.flatMap(team => data.seasons.filter(season => day >= season.start && day <= season.end && visible({ teamId: team.id, seasonId: season.id }))
      .map(season => ({ teamId: team.id, seasonId: season.id, memberIds: expectedMembers(data, team.id, season.id, day)
        .filter(id => manage({ teamId: team.id, seasonId: season.id }) || own.some(member => member.id === id)) }))),
    coverage: (data.coverage ?? []).filter(grant => grant.day === clock.day && manage(grant)),
  };
}
