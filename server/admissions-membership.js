import { randomUUID } from 'node:crypto';
import { requireCondition } from './queue.js';

const ordinaryRoles = ['junior', 'senior', 'senior_star'];
const managementRoles = ['leader', 'assistant'];
export const membershipProfileFields = { faculty: 120, major: 120, phone: 32 };
export const canOverseeAdmissions = user => ['admin', 'admissions_office'].includes(user.role);
export const admissionsData = state => state.admissions ?? { teams: [], seasons: [], memberships: [], audit: [] };

function label(value, max = 120) {
  requireCondition(typeof value === 'string' && value.trim() && value.trim().length <= max, 'Enter a valid name.');
  return value.trim();
}

export function validDay(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

function verifyOffice(user) {
  requireCondition(canOverseeAdmissions(user), 'Admissions Office access required.', 403);
}

export function recordAdmissionsChange(state, user, clock, action, before, after) {
  state.admissions ??= admissionsData(state);
  state.admissions.audit.push({
    id: randomUUID(), actorId: user.id, day: clock.day, at: Date.now(), action, before, after,
  });
  return after;
}

export function verifiedStudentEmail(user) {
  if (user?.role !== 'student' || !user.google_subject || !user.email) return null;
  return user.email.toLowerCase();
}

export function linkedMemberships(state, user) {
  const email = verifiedStudentEmail(user);
  return email ? admissionsData(state).memberships.filter(member => member.email === email) : [];
}

export function currentMemberships(state, user, day) {
  const { seasons } = admissionsData(state);
  const activeSeasons = new Set(seasons.filter(season => season.start <= day && day <= season.end).map(season => season.id));
  return linkedMemberships(state, user).filter(member => member.active && activeSeasons.has(member.seasonId));
}

export function canManageTeam(state, user, teamId, seasonId, day) {
  return canOverseeAdmissions(user) || currentMemberships(state, user, day).some(member =>
    member.teamId === teamId && member.seasonId === seasonId && managementRoles.includes(member.role));
}

export function canReadTeamReports(state, user, teamId, day) {
  return canOverseeAdmissions(user) || currentMemberships(state, user, day).some(member =>
    member.teamId === teamId && managementRoles.includes(member.role));
}

export function createTeam(state, user, input, clock) {
  verifyOffice(user);
  const name = label(input.name);
  const data = state.admissions ??= admissionsData(state);
  requireCondition(!data.teams.some(team => team.name.toLowerCase() === name.toLowerCase()), 'This team already exists.', 409);
  const team = { id: randomUUID(), name };
  data.teams.push(team);
  return recordAdmissionsChange(state, user, clock, 'team.created', null, team);
}

export function createSeason(state, user, input, clock) {
  verifyOffice(user);
  const name = label(input.name);
  const { start, end } = input;
  requireCondition(validDay(start) && validDay(end) && start <= end, 'Enter a valid season date range.');
  const data = state.admissions ??= admissionsData(state);
  requireCondition(!data.seasons.some(season => season.name.toLowerCase() === name.toLowerCase()), 'This season already exists.', 409);
  const season = { id: randomUUID(), name, start, end };
  data.seasons.push(season);
  return recordAdmissionsChange(state, user, clock, 'season.created', null, season);
}

export function changeMembership(state, user, input, clock, accounts = [], renewalYear) {
  const { teamId, seasonId, active, revision } = input;
  let { role } = input;
  requireCondition(canManageTeam(state, user, teamId, seasonId, clock.day), 'Team management access required.', 403);
  const data = admissionsData(state);
  requireCondition(data.teams.some(team => team.id === teamId) && data.seasons.some(season => season.id === seasonId),
    'Select an existing team and season.', 404);
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  requireCondition(email.length <= 190 && /^[^@\s]+@miuegypt\.edu\.eg$/.test(email), 'Enter a university email address.');
  const account = accounts.find(account => account.email?.toLowerCase() === email);
  const legacyUsher = ['outside', 'inside_007', 'inside_oob'].includes(account?.role);
  requireCondition(!account || account.role === 'student' || active === false || (legacyUsher && canOverseeAdmissions(user)),
    'The email belongs to a non-student account.', 409);
  const previous = data.memberships.find(member => member.seasonId === seasonId && member.email === email);
  requireCondition(!previous || previous.teamId === teamId, 'This student already has a membership in another team for this season.', 409);
  if (!canOverseeAdmissions(user)) {
    requireCondition(ordinaryRoles.includes(role) && (!previous || ordinaryRoles.includes(previous.role)),
      'Only Admissions Office or Admin can manage leaders and assistants.', 403);
  }
  requireCondition([...ordinaryRoles, ...managementRoles].includes(role) && typeof active === 'boolean', 'Choose a valid membership role and status.');
  const name = label(input.name);
  const studentId = typeof input.studentId === 'string' ? input.studentId.trim() : '';
  requireCondition(/^[0-9]{1,30}$/.test(studentId), 'Enter a valid student ID as text.');
  requireCondition(!data.memberships.some(member => member.studentId === studentId && member.email !== email),
    'This student ID is already associated with another email.', 409);
  requireCondition(active || previous, 'Membership not found.', 404);
  requireCondition((previous?.revision ?? 0) === revision, 'Membership changed. Reload and try again.', 409);
  const profile = Object.fromEntries(Object.entries(membershipProfileFields).map(([field, max]) => {
    const value = input[field] ?? previous?.[field] ?? '';
    requireCondition(typeof value === 'string' && value.trim().length <= max, 'Enter valid membership profile information.');
    return [field, value.trim()];
  }));
  requireCondition(!profile.phone || /^\+?[0-9 ()-]+$/.test(profile.phone), 'Enter a valid phone number.');
  const studyYear = input.studyYear ?? previous?.studyYear ?? '';
  requireCondition(typeof studyYear === 'string' && /^(?:[1-7])?$/.test(studyYear), 'Enter a study year from 1 to 7.');
  const earnStar = Boolean(renewalYear && active && previous?.active &&
    ['senior', 'senior_star'].includes(previous.role) && ['senior', 'senior_star'].includes(role) &&
    (previous.renewalYear ?? 0) < renewalYear);
  if (earnStar || (renewalYear && previous?.role === 'senior_star' && role === 'senior')) role = 'senior_star';
  const starCount = (previous?.starCount ?? Number(previous?.role === 'senior_star')) + Number(earnStar);
  if (previous && previous.name === name && previous.studentId === studentId && previous.active === active && previous.role === role &&
    !earnStar && (previous.studyYear ?? '') === studyYear && Object.entries(profile).every(([field, value]) => (previous[field] ?? '') === value)) return previous;
  const next = {
    id: previous?.id ?? randomUUID(), teamId, seasonId, email, name, studentId, role, active,
    joinedOn: previous?.joinedOn ?? clock.day, revision: revision + 1, ...profile, studyYear,
    starCount: role === 'senior_star' ? Math.max(1, starCount) : starCount,
    ...((earnStar || previous?.renewalYear) && { renewalYear: earnStar ? renewalYear : previous.renewalYear }),
  };
  if (previous) data.memberships[data.memberships.indexOf(previous)] = next;
  else data.memberships.push(next);
  return recordAdmissionsChange(state, user, clock, 'membership.changed', previous ?? null, next);
}

export function admissionsOverview(state, user, clock) {
  const data = admissionsData(state);
  if (canOverseeAdmissions(user)) return { teams: data.teams, seasons: data.seasons, memberships: data.memberships };
  const current = currentMemberships(state, user, clock.day);
  const linked = linkedMemberships(state, user);
  requireCondition(linked.length, 'Admissions membership required.', 403);
  const teamIds = new Set(current.map(member => member.teamId));
  const managed = current.filter(member => managementRoles.includes(member.role));
  const managedTeams = new Set(managed.map(member => member.teamId));
  const managedSeasons = new Set(managed.map(member => member.teamId + ':' + member.seasonId));
  const reportScopes = [...new Map(data.memberships.filter(member => managedTeams.has(member.teamId))
    .map(({ teamId, seasonId }) => [teamId + ':' + seasonId, { teamId, seasonId }])).values()];
  return {
    teams: data.teams.filter(team => teamIds.has(team.id)),
    seasons: data.seasons.filter(season => current.some(member => member.seasonId === season.id) || reportScopes.some(scope => scope.seasonId === season.id)),
    managedScopes: managed.map(({ teamId, seasonId }) => ({ teamId, seasonId })),
    reportScopes,
    directory: data.memberships.filter(member => member.active && current.some(own =>
      own.teamId === member.teamId && own.seasonId === member.seasonId)).map(member => ({
      id: member.id, name: member.name, email: member.email, role: member.role, starCount: member.starCount,
      ...(managedSeasons.has(member.teamId + ':' + member.seasonId) && { phone: member.phone }),
    })),
    memberships: data.memberships.filter(member =>
      current.some(own => own.id === member.id) || managedTeams.has(member.teamId)),
  };
}
