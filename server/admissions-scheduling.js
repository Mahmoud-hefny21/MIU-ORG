import { randomUUID } from 'node:crypto';
import { admissionsData, canManageTeam, canReadTeamReports, canOverseeAdmissions, canRunDay, currentMemberships, operationalDay,
  recordAdmissionsChange, validDay, verifiedStudentEmail } from './admissions-membership.js';
import { requireCondition } from './queue.js';
import { serviceCatalog, serviceRooms } from './service-catalog.js';

const defaultWeekdays = [0, 1, 2, 3, 4];
const taskCapabilities = ['outside', 'room_007', 'room_oob'];

// Room 007 and Room OOB already have their own tools (room_007, room_oob); staff offices are not usher tools.
const excludedTaskRooms = new Set(['Room 007', 'Room OOB', 'Registrar Office', 'Finance Office', 'Academic Advising']);
function configuredCapabilities(state) {
  return [...new Set([...taskCapabilities, ...Object.entries(serviceCatalog(state)).flatMap(([key, service]) =>
    serviceRooms(key, service).filter(room => !excludedTaskRooms.has(room)).map(room => 'room:' + room))])];
}

// The tools a leader switches on for each task: scan arrivals, walk-ins, desk control (edit visits, move visitors
// between rooms, see every room) and one tool per room (that room's visitors and files).
const outsideTools = ['scan', 'walk_in', 'desk'];
const toolKeys = state => [...outsideTools, ...configuredCapabilities(state).filter(tool => tool !== 'outside')];

// Tasks saved before tools were picked one by one keep exactly what their single tool gave them.
export function taskTools(task) {
  if (Array.isArray(task.tools)) return task.tools;
  return task.capability === 'outside' ? outsideTools : task.capability ? [task.capability] : ['scan', 'walk_in'];
}

// input.tools is the list of tools; input.capability is the older single-tool form, still accepted.
function readTools(state, input, current = []) {
  const tools = Array.isArray(input.tools) ? input.tools : taskTools({ capability: input.capability || null });
  requireCondition(tools.length <= 50 && tools.every(tool => current.includes(tool) || toolKeys(state).includes(tool)),
    'Select a valid operational tool.');
  return [...new Set(tools)];
}

function scope(state, user, input, clock, allowed = canManageTeam) {
  const { teamId, seasonId } = input;
  requireCondition(allowed(state, user, teamId, seasonId, clock.day), 'Team management access required.', 403);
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
  const tools = readTools(state, input);
  const tasks = data.tasks ??= [];
  requireCondition(!tasks.some(task => matching(task, teamId, seasonId) && task.name.toLowerCase() === name.toLowerCase()),
    'This task already exists.', 409);
  const task = { id: randomUUID(), teamId, seasonId, name, tools };
  tasks.push(task);
  return recordAdmissionsChange(state, user, clock, 'task.created', null, task);
}

// Leaders and assistants can rename a task or change its tools. Everyone on the task gets the new tools at once.
export function updateTask(state, user, input, clock) {
  const { data, teamId, seasonId } = scope(state, user, input, clock);
  const task = (data.tasks ?? []).find(item => item.id === input.id && matching(item, teamId, seasonId));
  requireCondition(task, 'Task not found.', 404);
  const name = input.name === undefined ? task.name : nameOf(input.name);
  const tools = input.tools === undefined && input.capability === undefined ? taskTools(task) : readTools(state, input, taskTools(task));
  requireCondition(!data.tasks.some(item => item.id !== task.id && matching(item, teamId, seasonId) && item.name.toLowerCase() === name.toLowerCase()),
    'This task already exists.', 409);
  const { capability, ...rest } = task;
  const next = { ...rest, name, tools };
  data.tasks[data.tasks.indexOf(task)] = next;
  return recordAdmissionsChange(state, user, clock, 'task.updated', task, next);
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
  const { data, season, teamId, seasonId } = scope(state, user, input, clock, canRunDay);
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
  // Publishing assigns work; it no longer counts as attendance. Members tap "I'm here" (or the leader marks them).
  // Keep the task recorded on existing presence in step with the new assignment.
  if (publish) {
    const taskOf = new Map(clean.map(item => [item.memberId, item.taskId]));
    for (const row of Object.values(data.attendance ?? {})) {
      if (row.day !== day) continue;
      for (const [key, source] of Object.entries(row.sources)) {
        if (!matching(source, teamId, seasonId) || source.eventId) continue;
        if (key === schedule.id && !taskOf.has(source.memberId)) delete row.sources[key];
        else if (key === schedule.id || key === 'here:' + source.memberId || key === 'marked:' + source.memberId) {
          row.sources[key] = { ...source, taskId: taskOf.get(source.memberId) ?? null };
        }
      }
    }
  }
  if (previous) schedules[schedules.indexOf(previous)] = schedule;
  else schedules.push(schedule);
  return recordAdmissionsChange(state, user, clock, publish ? 'schedule.published' : 'schedule.draft', previous, schedule);
}

function publishedTask(data, teamId, seasonId, memberId, day) {
  return (data.schedules ?? []).find(item => matching(item, teamId, seasonId) && item.day === day)
    ?.published?.find(item => item.memberId === memberId)?.taskId ?? null;
}

const presenceKeys = memberId => ['here:' + memberId, 'marked:' + memberId, 'self:' + memberId];

// "I'm here": a member with a published task today (or a leader, assistant or backup) records their own presence.
export function markHere(state, user, input, clock) {
  const data = state.admissions ??= admissionsData(state);
  const { teamId, seasonId } = input ?? {};
  const day = operationalDay(state, clock);
  const member = currentMemberships(state, user, day).find(item => matching(item, teamId, seasonId));
  requireCondition(member, 'Admissions membership required.', 403);
  const taskId = publishedTask(data, teamId, seasonId, member.id, day);
  requireCondition(taskId || canRunDay(state, user, teamId, seasonId, day),
    'Your task for today is not published yet.', 409);
  const existing = data.attendance?.[attendanceKey(member.email, day)];
  const already = presenceKeys(member.id).map(key => existing?.sources[key]).find(Boolean);
  if (already) return { day, at: already.at ?? null };
  const at = Date.now();
  setAttendance(data, member, day, 'here:' + member.id, { teamId, seasonId, memberId: member.id, taskId, at });
  recordAdmissionsChange(state, user, clock, 'attendance.here', null, { memberId: member.id, day, at });
  return { day, at };
}

// Leader, assistant or backup marks a member present (forgot to tap) or not present (tapped but was not there).
export function markPresence(state, user, input, clock) {
  const { data, season, teamId, seasonId } = scope(state, user, input, clock, canRunDay);
  const { memberId, day, present } = input;
  requireCondition(validDay(day) && day >= season.start && day <= season.end && day <= clock.day && typeof present === 'boolean',
    'Choose a valid date and attendance status.');
  const member = data.memberships.find(item => item.id === memberId && matching(item, teamId, seasonId));
  requireCondition(member, 'Member not found.', 404);
  const key = attendanceKey(member.email, day);
  const before = data.attendance?.[key] ?? null;
  if (present) {
    const already = presenceKeys(member.id).some(source => before?.sources[source]);
    if (!already) setAttendance(data, member, day, 'marked:' + member.id,
      { teamId, seasonId, memberId: member.id, taskId: publishedTask(data, teamId, seasonId, member.id, day), at: Date.now(), markedBy: user.id });
  } else {
    for (const source of presenceKeys(member.id)) setAttendance(data, member, day, source, null);
    const schedule = (data.schedules ?? []).find(item => matching(item, teamId, seasonId) && item.day === day);
    if (schedule) setAttendance(data, member, day, schedule.id, null);
  }
  recordAdmissionsChange(state, user, clock, 'attendance.marked', before, { memberId: member.id, day, present });
  return { memberId: member.id, day, present };
}

// Leaders and assistants name an ordinary member to run the day while they are away.
export function saveBackup(state, user, input, clock) {
  const { data, season, teamId, seasonId } = scope(state, user, input, clock);
  const backups = data.backups ??= [];
  if (input.id) {
    const previous = backups.find(item => item.id === input.id && matching(item, teamId, seasonId));
    requireCondition(previous, 'Backup not found.', 404);
    const next = { ...previous, active: false, endedBy: user.id };
    backups[backups.indexOf(previous)] = next;
    return recordAdmissionsChange(state, user, clock, 'backup.ended', previous, next);
  }
  const { memberId, start, end } = input;
  const member = data.memberships.find(item => item.id === memberId && item.active && matching(item, teamId, seasonId));
  requireCondition(member && !['leader', 'assistant'].includes(member.role), 'Choose an active junior or senior member.');
  requireCondition(validDay(start) && validDay(end) && start <= end && start >= season.start && end <= season.end && end >= clock.day,
    'Choose backup dates within the season.');
  requireCondition(!backups.some(item => item.active && item.memberId === memberId && item.start <= end && start <= item.end),
    'This member is already a backup on these dates.', 409);
  const backup = { id: randomUUID(), teamId, seasonId, memberId, start, end, active: true, createdBy: user.id };
  backups.push(backup);
  return recordAdmissionsChange(state, user, clock, 'backup.saved', null, backup);
}

export function operationalCapabilities(state, user, day) {
  const data = admissionsData(state);
  const memberships = currentMemberships(state, user, day);
  const ids = new Set(memberships.map(member => member.id));
  const result = new Set();
  if (!ids.size) return result;
  const tasks = new Map((data.tasks ?? []).map(task => [task.id, taskTools(task)]));
  for (const schedule of data.schedules ?? []) {
    if (schedule.day !== day) continue;
    for (const assignment of schedule.published ?? []) {
      if (ids.has(assignment.memberId)) for (const tool of tasks.get(assignment.taskId) ?? []) result.add(tool);
    }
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
  const run = item => canRunDay(state, user, item.teamId, item.seasonId, clock.day);
  const visible = item => manage(item) || own.some(member => matching(member, item.teamId, item.seasonId));
  const reportable = item => canReadTeamReports(state, user, item.teamId, clock.day);
  const attendance = Object.values(data.attendance ?? {}).flatMap(row => {
    const sources = attendanceSources(row).filter(source => row.email === email || run(source));
    return sources.length ? [{ day: row.day, email: row.email, sources }] : [];
  });
  const tasks = (data.tasks ?? []).filter(task => visible(task) || reportable(task) ||
    attendance.some(row => row.sources.some(source => source.taskId === task.id))).map(task => ({ ...task, tools: taskTools(task) }));
  return {
    day, today: clock.day, own: memberships.map(member => ({ ...member, seasonName: data.seasons.find(season => season.id === member.seasonId)?.name })), tasks, attendance,
    tools: toolKeys(state),
    events: (data.events ?? []).filter(event => visible(event) || reportable(event) || attendance.some(row => row.sources.some(source => source.eventId === event.id)))
      .map(({ id, name, teamId, seasonId }) => ({ id, name, teamId, seasonId })),
    corrections: (data.corrections ?? []).filter(item => item.email === email || manage(item)),
    batches: (data.batches ?? []).filter(item => visible(item) || reportable(item)).map(batch => reportable(batch) ? batch : {
      ...batch, members: batch.members.filter(id => own.some(member => member.id === id)),
      exceptions: batch.exceptions.filter(exception => !exception.memberId || own.some(member => member.id === exception.memberId)),
    }),
    schedules: (data.schedules ?? []).filter(schedule => schedule.day === day && (visible(schedule) || reportable(schedule)) && (run(schedule) || schedule.published))
      .map(schedule => run(schedule) ? schedule : { ...schedule, draft: null }),
    // The latest earlier distribution per team, so a leader can repeat it in one tap.
    lastPublished: Object.values(Object.fromEntries((data.schedules ?? [])
      .filter(schedule => schedule.published?.length && schedule.day < day && run(schedule))
      .sort((a, b) => a.day.localeCompare(b.day))
      .map(({ teamId, seasonId, day: publishedDay, published }) => [teamId + ':' + seasonId, { teamId, seasonId, day: publishedDay, published }]))),
    expected: data.teams.flatMap(team => data.seasons.filter(season => day >= season.start && day <= season.end && visible({ teamId: team.id, seasonId: season.id }))
      .map(season => ({ teamId: team.id, seasonId: season.id, memberIds: expectedMembers(data, team.id, season.id, day)
        .filter(id => run({ teamId: team.id, seasonId: season.id }) || own.some(member => member.id === id)) }))),
    backups: (data.backups ?? []).filter(backup => backup.active && backup.end >= clock.day &&
      (manage(backup) || own.some(member => member.id === backup.memberId))),
  };
}
