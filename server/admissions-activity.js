import { addReportSheet, createReportWorkbook } from './excel-template.js';
import { admissionsData, canOverseeAdmissions, validDay } from './admissions-membership.js';
import { attendanceSources } from './admissions-scheduling.js';
import { requireCondition } from './validation.js';
import { formatMiuId } from '../src/miu-id.js';
import { membershipRoleLabels } from '../src/role-labels.js';

const membershipRoleNames = membershipRoleLabels;
const shiftDay = (day, days) => new Date(Date.parse(day) + days * 864e5).toISOString().slice(0, 10);

// Who actually works: assigned days, days present, missed days and the work they recorded.
// Admissions Office and Admin only.
export function memberActivity(state, user, accounts, query, clock) {
  requireCondition(canOverseeAdmissions(user), 'Admissions Office access required.', 403);
  const to = query.to || clock.day;
  const from = query.from || shiftDay(to, -13);
  requireCondition(validDay(from) && validDay(to) && from <= to, 'Choose a valid date range.');
  const data = admissionsData(state);
  const teamId = query.teamId || null;
  const lastDay = to < clock.day ? to : clock.day;
  const inRange = day => day >= from && day <= to;
  const seasons = new Map(data.seasons.map(season => [season.id, season]));
  const teams = new Map(data.teams.map(team => [team.id, team.name]));
  const accountIds = new Map(accounts.filter(account => account.email).map(account => [account.email.toLowerCase(), account.id]));

  const taskNames = new Map((data.tasks ?? []).map(task => [task.id, task.name]));
  const emptyWork = () => ({ checkIns: 0, walkIns: 0, filesReady: 0, fileRequests: 0 });
  // history.get(memberId).get(day) = { day, taskId, assigned, present, ...work that day }
  const history = new Map();
  const dayEntry = (memberId, day) => {
    if (!history.has(memberId)) history.set(memberId, new Map());
    const days = history.get(memberId);
    if (!days.has(day)) days.set(day, { day, taskId: null, assigned: false, present: false, ...emptyWork() });
    return days.get(day);
  };
  for (const schedule of data.schedules ?? []) {
    if (!inRange(schedule.day) || schedule.day > lastDay) continue;
    for (const item of schedule.published ?? []) Object.assign(dayEntry(item.memberId, schedule.day), { assigned: true, taskId: item.taskId });
  }
  for (const row of Object.values(data.attendance ?? {})) {
    if (!inRange(row.day)) continue;
    for (const source of attendanceSources(row)) {
      const entry = dayEntry(source.memberId, row.day);
      entry.present = true;
      entry.taskId ??= source.taskId ?? null;
    }
  }
  // Work per account per day, so each history day shows what the member did.
  const work = new Map();
  const count = (id, day, field) => {
    if (!id) return;
    if (!work.has(id)) work.set(id, new Map());
    const days = work.get(id);
    if (!days.has(day)) days.set(day, emptyWork());
    days.get(day)[field] += 1;
  };
  for (const ticket of state.tickets ?? []) {
    if (!inRange(ticket.day)) continue;
    if (ticket.walkInBy) count(ticket.walkInBy, ticket.day, 'walkIns');
    else count(ticket.checkedInBy, ticket.day, 'checkIns');
    count(ticket.preparedBy, ticket.day, 'filesReady');
  }
  for (const request of data.fileRequests ?? []) if (inRange(request.day)) count(request.requesterId, request.day, 'fileRequests');

  const members = data.memberships.filter(member => {
    const season = seasons.get(member.seasonId);
    return season && season.start <= to && season.end >= from && (!teamId || member.teamId === teamId) &&
      (member.active || history.has(member.id));
  }).map(member => {
    for (const [day, done] of work.get(accountIds.get(member.email)) ?? []) Object.assign(dayEntry(member.id, day), done);
    const days = [...(history.get(member.id)?.values() ?? [])].sort((a, b) => b.day.localeCompare(a.day))
      .map(({ taskId, ...entry }) => ({ ...entry, task: taskNames.get(taskId) ?? null }));
    const total = field => days.reduce((sum, entry) => sum + entry[field], 0);
    const done = { checkIns: total('checkIns'), walkIns: total('walkIns'), filesReady: total('filesReady'), fileRequests: total('fileRequests') };
    const presentDays = days.filter(entry => entry.present);
    // Summary per task: days given, days came, days missed and the work done on that task.
    const perTask = new Map();
    for (const entry of days) {
      const name = entry.task ?? 'No task';
      const row = perTask.get(name) ?? { task: name, assigned: 0, came: 0, missed: 0, ...emptyWork() };
      row.assigned += Number(entry.assigned);
      row.came += Number(entry.present);
      row.missed += Number(entry.assigned && !entry.present);
      for (const field of Object.keys(emptyWork())) row[field] += entry[field];
      perTask.set(name, row);
    }
    const byTask = [...perTask.values()].sort((a, b) => b.came - a.came || b.checkIns - a.checkIns || a.task.localeCompare(b.task));
    return {
      id: member.id, name: member.name, email: member.email, studentId: member.studentId, role: member.role, starCount: member.starCount, active: member.active,
      team: teams.get(member.teamId) ?? '', season: seasons.get(member.seasonId)?.name ?? '',
      assigned: days.filter(entry => entry.assigned).length, present: presentDays.length,
      missed: days.filter(entry => entry.assigned && !entry.present).length,
      lastPresent: presentDays[0]?.day ?? null, ...done,
      tasks: byTask.filter(row => row.came).map(row => ({ name: row.task, days: row.came })),
      byTask,
      // Worked: was there on a day, or did any recorded work (check-ins, walk-ins, files) in the range.
      worked: presentDays.length > 0 || done.checkIns + done.walkIns + done.filesReady + done.fileRequests > 0,
    };
  }).sort((a, b) => Number(b.worked) - Number(a.worked) || b.checkIns - a.checkIns || b.present - a.present ||
    b.walkIns + b.filesReady - (a.walkIns + a.filesReady) || a.name.localeCompare(b.name));
  return {
    from, to, teamId, teams: data.teams.map(team => ({ id: team.id, name: team.name })), members,
    totals: {
      members: members.length,
      working: members.filter(member => member.worked).length,
      notWorking: members.filter(member => !member.worked).length,
      missed: members.reduce((total, member) => total + member.missed, 0),
    },
  };
}

export async function memberActivityReport(activity) {
  const workbook = await createReportWorkbook('MIU Admissions — Member activity');
  const metric = label => ({ label, width: 14, align: 'center' });
  addReportSheet(workbook, 'Activity', [{ label: 'Name', width: 28 }, { label: 'Student ID', width: 14 }, { label: 'Email', width: 32 },
    { label: 'Role', width: 12 }, { label: 'Team', width: 22 }, { label: 'Season', width: 22 }, { label: 'Worked?', width: 14, align: 'center' },
    ...['Assigned days', 'Present days', 'Missed days', 'Check-ins', 'Walk-ins', 'Files ready', 'File requests'].map(metric),
    { label: 'Last present', width: 15 }],
  activity.members.map(member => [member.name, formatMiuId(member.studentId), member.email, membershipRoleNames[member.role] ?? member.role,
    member.team, member.season, member.worked ? 'Worked' : 'Did not work', member.assigned, member.present, member.missed, member.checkIns, member.walkIns,
    member.filesReady, member.fileRequests, member.lastPresent ?? '—']));
  addReportSheet(workbook, 'By task', [{ label: 'Name', width: 28 }, { label: 'Student ID', width: 14 }, { label: 'Task', width: 22 },
    ...['Days given', 'Days came', 'Days missed', 'Check-ins', 'Walk-ins', 'Files ready', 'File requests'].map(metric)],
  activity.members.flatMap(member => member.byTask.map(row => [member.name, formatMiuId(member.studentId), row.task,
    row.assigned, row.came, row.missed, row.checkIns, row.walkIns, row.filesReady, row.fileRequests])));
  return workbook.xlsx.writeBuffer();
}
