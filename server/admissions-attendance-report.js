import { addReportSheet, createReportWorkbook, excelDate } from './excel-template.js';
import { admissionsData, canReadTeamReports, validDay } from './admissions-membership.js';
import { attendanceSources } from './admissions-scheduling.js';
import { requireCondition } from './queue.js';
import { formatMiuId } from '../src/miu-id.js';
import { membershipRoleLabels } from '../src/role-labels.js';

export async function attendanceWorkbook(state, user, query, clock) {
  const { teamId, seasonId, from, to, batch, member, role, task, event } = query;
  requireCondition(canReadTeamReports(state, user, teamId, clock.day), 'Team reporting access required.', 403);
  requireCondition((!from || validDay(from)) && (!to || validDay(to)) && (!from || !to || from <= to), 'Choose a valid date range.');
  const data = admissionsData(state);
  const members = new Map(data.memberships.filter(item => item.teamId === teamId && item.seasonId === seasonId).map(item => [item.id, item]));
  const tasks = new Map((data.tasks ?? []).map(item => [item.id, item.name]));
  const events = new Map((data.events ?? []).map(item => [item.id, item.name]));
  const batchRecord = batch && data.batches?.find(item => item.id === batch && item.teamId === teamId && item.seasonId === seasonId);
  requireCondition(!batch || batchRecord, 'Batch not found.', 404);
  const identity = [{ label: 'Name', width: 30 }, { label: 'MIU email', width: 36 }, { label: 'Student ID', format: '@' }, 'Role'];
  const detail = [];
  const totals = new Map();
  const rows = Object.values(data.attendance ?? {}).sort((a, b) => a.day.localeCompare(b.day) || a.email.localeCompare(b.email));
  for (const row of rows) {
    if ((from && row.day < from) || (to && row.day > to)) continue;
    const sources = attendanceSources(row).filter(source => members.has(source.memberId) &&
      (!member || member === source.memberId) && (!role || role === members.get(source.memberId).role) &&
      (!task || task === source.taskId) && (!event || event === source.eventId) &&
      (!batchRecord || (row.day >= batchRecord.start && row.day <= batchRecord.end &&
        (batchRecord.exceptions.find(exception => exception.day === row.day && exception.memberId === source.memberId)?.include ??
          (batchRecord.weekdays.includes(new Date(row.day + 'T00:00:00Z').getUTCDay()) &&
            !batchRecord.exceptions.some(exception => exception.day === row.day && !exception.memberId) &&
            batchRecord.members.includes(source.memberId))))));
    if (!sources.length) continue;
    const entry = members.get(sources[0].memberId);
    detail.push([entry.name, entry.email, formatMiuId(entry.studentId), membershipRoleLabels[entry.role] ?? entry.role, excelDate(row.day),
      [...new Set(sources.map(source => source.eventTask || tasks.get(source.taskId)).filter(Boolean))].join(', '),
      [...new Set(sources.map(source => events.get(source.eventId)).filter(Boolean))].join(', ')]);
    totals.set(entry.id, (totals.get(entry.id) ?? 0) + 1);
  }
  const summary = [...totals].map(([id, total]) => {
    const entry = members.get(id);
    return [entry.name, entry.email, formatMiuId(entry.studentId), membershipRoleLabels[entry.role] ?? entry.role, total];
  });
  const workbook = await createReportWorkbook('MIU Admissions — Attendance');
  addReportSheet(workbook, 'Summary', [...identity, { label: 'Total days', align: 'center' }], summary);
  addReportSheet(workbook, 'Detailed', [...identity, { label: 'Date', format: 'yyyy-mm-dd', align: 'center' }, 'Tasks', 'Events'], detail);
  return workbook.xlsx.writeBuffer();
}
