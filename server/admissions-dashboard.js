import { addReportSheet, createReportWorkbook, excelDate } from './excel-template.js';
import { admissionsData, canReadTeamReports, canOverseeAdmissions, linkedMemberships, validDay } from './admissions-membership.js';
import { operationsAccess } from './admissions-operation-access.js';
import { attendanceSources, expectedMembers } from './admissions-scheduling.js';
import { serviceCatalog, serviceRooms } from './service-catalog.js';
import { requireCondition } from './validation.js';

export function admissionsDashboard(state, user, clock, day = clock.day) {
  const data = admissionsData(state);
  requireCondition(validDay(day) && day <= clock.day, 'Choose a current or past date.');
  const oversight = canOverseeAdmissions(user);
  const memberships = linkedMemberships(state, user);
  requireCondition(oversight || memberships.length, 'Admissions membership required.', 403);
  const access = operationsAccess(state, user, clock);
  const teams = [];
  const attendance = Object.values(data.attendance ?? {}).filter(row => row.day === day);
  const ownIds = new Set(memberships.map(member => member.id));
  const taskNames = new Map((data.tasks ?? []).map(task => [task.id, task.name]));
  const teamNames = new Map(data.teams.map(team => [team.id, team.name]));
  const personal = memberships.length ? {
    expected: memberships.some(member => expectedMembers(data, member.teamId, member.seasonId, day).includes(member.id)),
    recorded: attendance.some(row => attendanceSources(row).some(source => ownIds.has(source.memberId))),
    tasks: (data.schedules ?? []).filter(schedule => schedule.day === day).flatMap(schedule =>
      (schedule.published ?? []).filter(item => ownIds.has(item.memberId) && taskNames.has(item.taskId))
        .map(item => ({ id: item.taskId, name: taskNames.get(item.taskId), team: teamNames.get(schedule.teamId) }))),
  } : null;
  for (const team of data.teams) for (const season of data.seasons) {
    if (season.start > day || season.end < day || !canReadTeamReports(state, user, team.id, clock.day)) continue;
    const scoped = item => item.teamId === team.id && item.seasonId === season.id;
    const schedule = data.schedules?.find(item => item.day === day && scoped(item));
    const counts = new Map();
    for (const assignment of schedule?.published ?? []) counts.set(assignment.taskId, (counts.get(assignment.taskId) ?? 0) + 1);
    teams.push({
      team: team.name, season: season.name, teamId: team.id, seasonId: season.id,
      expected: expectedMembers(data, team.id, season.id, day).length,
      recorded: attendance.filter(row => attendanceSources(row).some(scoped)).length,
      assigned: schedule?.published?.length ?? 0,
      batches: (data.batches ?? []).filter(item => scoped(item) && item.start <= day && item.end >= day).map(item => item.name),
      leaders: data.memberships.filter(member => scoped(member) && member.active &&
        ['leader', 'assistant'].includes(member.role)).map(member => member.name),
      pendingCorrections: (data.corrections ?? []).filter(item => scoped(item) && item.day === day && item.status === 'pending').length,
      openFiles: (data.fileRequests ?? []).filter(item => scoped(item) && item.day === day && ['pending', 'searching', 'found'].includes(item.status)).length,
      membershipChanges: data.audit.filter(item => item.day === day && item.action === 'membership.changed' && scoped(item.after)).length,
      events: (data.events ?? []).filter(item => scoped(item) && item.published && item.start <= day && item.end >= day).map(item => item.name),
      tasks: (data.tasks ?? []).filter(item => counts.has(item.id)).map(item => ({ name: item.name, count: counts.get(item.id) })),
    });
  }
  const catalog = serviceCatalog(state);
  const allRooms = new Set(Object.entries(catalog).flatMap(([key, service]) => serviceRooms(key, service)));
  const tickets = state.tickets.filter(ticket => ticket.day === day);
  const rooms = [...allRooms].filter(room => oversight || access.teamRooms.has(room)).map(room => {
    const entries = tickets.filter(ticket => ticket.room === room);
    const staff = new Set(Object.entries(state.activeStaff ?? {}).flatMap(([key, people]) => Object.values(people)
      .filter(member => (!member.day || member.day === day) && (member.room === room ||
        (!member.room && catalog[key]?.location === room && serviceRooms(key, catalog[key]).length === 1))).map(member => member.id)));
    const waits = entries.filter(ticket => ticket.checkedInAt && ticket.calledAt >= ticket.checkedInAt)
      .map(ticket => ticket.calledAt - ticket.checkedInAt);
    const requests = (data.fileRequests ?? []).filter(item => item.room === room && item.day === day &&
      (oversight || teams.some(team => team.teamId === item.teamId && team.seasonId === item.seasonId)));
    return {
      room, staff: day === clock.day ? staff.size : null, waiting: entries.filter(ticket => ticket.status === 'checked_in').length,
      serving: entries.filter(ticket => ticket.status === 'called').length,
      completed: entries.filter(ticket => ticket.status === 'completed').length,
      ready: entries.filter(ticket => ticket.handoff === 'ready').length,
      averageWait: waits.length ? Math.round(waits.reduce((total, wait) => total + wait, 0) / waits.length / 60000) : null,
      sample: waits.length, fileRequests: requests.length,
      deliveredFiles: requests.filter(item => item.status === 'delivered').length,
    };
  });
  return { day, teams, rooms, personal };
}

export async function admissionsDashboardReport(dashboard) {
  const workbook = await createReportWorkbook('MIU Admissions — Operations');
  const day = excelDate(dashboard.day);
  const dateColumn = { label: 'Date', width: 15, format: 'yyyy-mm-dd', align: 'center' };
  const metric = label => ({ label, width: 18, align: 'center' });
  addReportSheet(workbook, 'Teams', [dateColumn, { label: 'Team', width: 28 }, { label: 'Season', width: 28 },
    ...['Expected', 'Recorded', 'Assigned', 'Pending corrections', 'Open file requests', 'Membership changes'].map(metric), { label: 'Events', width: 32 }],
  dashboard.teams.map(item => [day, item.team, item.season, item.expected, item.recorded,
    item.assigned, item.pendingCorrections, item.openFiles, item.membershipChanges, item.events.join(', ')]));
  addReportSheet(workbook, 'Rooms', [dateColumn, 'Room',
    ...['Waiting', 'Serving', 'Completed', 'Ready', 'Staff', 'Average wait (min)', 'Wait samples', 'File requests', 'Delivered files'].map(metric)],
  dashboard.rooms.map(item => [day, item.room, item.waiting, item.serving, item.completed, item.ready,
    item.staff, item.averageWait, item.sample, item.fileRequests, item.deliveredFiles]));
  return workbook.xlsx.writeBuffer();
}
