import { randomUUID } from 'node:crypto';
import { addReportSheet, createReportWorkbook } from './excel-template.js';
import { admissionsData, canManageTeam, canOverseeAdmissions, changeMembership, recordAdmissionsChange } from './admissions-membership.js';
import { requireCondition } from './queue.js';
import { membershipRoleFromText, membershipRoleLabels } from '../src/role-labels.js';

export const membershipColumns = ['Full name', 'MIU email', 'Student ID', 'Faculty', 'Major', 'Phone', 'Role', 'Team', 'Season', 'Status'];
const rosterColumns = [...membershipColumns, 'Study year', 'Senior stars'];
const managerRoles = ['leader', 'assistant'];
const rosterRevision = (data, teamId, seasonId) => data.memberships
  .filter(member => member.teamId === teamId && member.seasonId === seasonId)
  .map(member => member.id + ':' + member.revision).sort().join(',');

export async function membershipTemplate(state, user, query, clock) {
  const workbook = await createReportWorkbook('MIU Admissions — Membership Template');
  const rows = [];
  if (query?.teamId || query?.seasonId) {
    requireCondition(canManageTeam(state, user, query.teamId, query.seasonId, clock.day), 'Team management access required.', 403);
    const data = admissionsData(state);
    const team = data.teams.find(item => item.id === query.teamId);
    const season = data.seasons.find(item => item.id === query.seasonId);
    requireCondition(team && season, 'Select an existing roster.', 404);
    for (const member of data.memberships.filter(item => item.active && item.teamId === team.id && item.seasonId === season.id)) {
      rows.push([member.name, member.email, member.studentId, member.faculty ?? '', member.major ?? '', member.phone ?? '',
        membershipRoleLabels[member.role] ?? member.role, team.name, season.name, 'Active', member.studyYear ?? '', member.starCount ?? Number(member.role === 'senior_star')]);
    }
  }
  const columns = rows.length ? rosterColumns : ['Full name', 'MIU email', 'Student ID', 'Faculty', 'Major', 'Phone', 'Role', 'Study year'];
  addReportSheet(workbook, 'Members', columns.map(label =>
    ['Student ID', 'Phone'].includes(label) ? { label, format: '@' } : label === 'MIU email' ? { label, width: 36 } : label), rows);
  return workbook.xlsx.writeBuffer();
}

export function previewMembershipImport(state, user, input, clock, accounts, now = Date.now()) {
  const { teamId, seasonId, rows } = input;
  const renewalYear = input.renewalYear;
  requireCondition(renewalYear === undefined || (Number.isInteger(renewalYear) && renewalYear === Number(clock.day.slice(0, 4))),
    'Choose the current renewal year.');
  requireCondition(canManageTeam(state, user, teamId, seasonId, clock.day), 'Team management access required.', 403);
  requireCondition(Array.isArray(rows) && rows.length > 0 && rows.length <= 500, 'Provide 1 to 500 spreadsheet rows.');
  const data = admissionsData(state);
  const team = data.teams.find(item => item.id === teamId);
  const season = data.seasons.find(item => item.id === seasonId);
  requireCondition(team && season, 'Select an existing team and season.', 404);
  const staged = { admissions: structuredClone({ ...data, audit: [] }) };
  const emails = new Set();
  const errors = [];
  const changes = [];
  const ready = [];
  for (const [index, row] of rows.entries()) {
    try {
      requireCondition(Array.isArray(row) && [8, membershipColumns.length, rosterColumns.length].includes(row.length) &&
        row.every(value => typeof value === 'string' && value.length <= 190), 'Use the template and text values.');
      const values = row.map(value => value.trim());
      if (values.length === 8) values.splice(7, 0, team.name, season.name, 'Active');
      const [name, rawEmail, studentId, faculty, major, phone, role, teamName, seasonName, status, studyYear] = values;
      const email = rawEmail.toLowerCase();
      requireCondition(!emails.has(email), 'Duplicate email in workbook.');
      emails.add(email);
      requireCondition(teamName === team.name && seasonName === season.name, 'Team and season must match the selected scope.');
      requireCondition(['', 'active', 'removed'].includes(status.toLowerCase()), 'Enter Active or Removed.');
      const active = status.toLowerCase() !== 'removed';
      const previous = data.memberships.find(member => member.seasonId === seasonId && member.email === email);
      const change = { teamId, seasonId, name, email, studentId, faculty, major, phone, studyYear, role: membershipRoleFromText(role) || previous?.role || 'junior', active, revision: previous?.revision ?? 0 };
      if (renewalYear && previous?.teamId === teamId && managerRoles.includes(previous.role) && !canOverseeAdmissions(user) &&
        previous.active && active && previous.role === change.role) {
        changes.push({ row: index + 2, name, email, action: 'Keep manager (Office-managed)' });
        continue;
      }
      const result = changeMembership(staged, user, change, clock, accounts, renewalYear);
      const action = !previous ? 'Add' : result.revision === previous.revision ? 'Unchanged' :
        !active ? 'Remove' : !previous.active ? 'Reinstate' : previous.role !== result.role ? 'Change role' : 'Update';
      changes.push({ row: index + 2, name, email, action: result.starCount > (previous?.starCount ?? Number(previous?.role === 'senior_star')) && renewalYear && previous
        ? action + ' · ' + result.starCount + ' senior stars' : action });
      ready.push(change);
    } catch (error) {
      if (!error.status || error.status >= 500) throw error;
      errors.push({ row: index + 2, message: error.message });
    }
  }
  const missing = data.memberships.filter(member => member.teamId === teamId && member.seasonId === seasonId &&
    member.active && !emails.has(member.email));
  const omitted = missing.length;
  if (errors.length) return { changes, errors, omitted };
  if (renewalYear) {
    for (const member of missing) {
      const protectedRole = managerRoles.includes(member.role) && !canOverseeAdmissions(user);
      changes.push({ name: member.name, email: member.email, action: protectedRole ? 'Keep manager (Office-managed)' : 'Remove · missing from annual roster' });
      if (!protectedRole) ready.push({ ...member, active: false });
    }
  }
  const previewId = randomUUID();
  data.importPreviews = (data.importPreviews ?? []).filter(preview => preview.expires > now && preview.actorId !== user.id);
  data.importPreviews.push({ id: previewId, actorId: user.id, expires: now + 15 * 60_000, rows: ready, teamId, seasonId, renewalYear,
    ...(renewalYear && { rosterRevision: rosterRevision(data, teamId, seasonId) }) });
  return { previewId, changes, errors, omitted };
}

export function confirmMembershipImport(state, user, input, clock, accounts, now = Date.now()) {
  const data = admissionsData(state);
  const preview = data.importPreviews?.find(item => item.id === input.previewId && item.actorId === user.id && item.expires > now);
  requireCondition(preview && input.confirm === true, 'Review and confirm a valid import preview.', 409);
  requireCondition(canManageTeam(state, user, preview.teamId, preview.seasonId, clock.day), 'Team management access required.', 403);
  requireCondition(!preview.renewalYear || preview.rosterRevision === rosterRevision(data, preview.teamId, preview.seasonId),
    'The roster changed after preview. Upload it again before confirming.', 409);
  const changed = preview.rows.reduce((count, row) =>
    count + Number(changeMembership(state, user, row, clock, accounts, preview.renewalYear).revision !== row.revision), 0);
  data.importPreviews = data.importPreviews.filter(item => item !== preview);
  return recordAdmissionsChange(state, user, clock, 'membership.imported', null,
    { teamId: preview.teamId, seasonId: preview.seasonId, rows: preview.rows.length, changed, renewalYear: preview.renewalYear });
}
