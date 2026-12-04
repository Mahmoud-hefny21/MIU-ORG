import { randomUUID } from 'node:crypto';
import { admissionsData, canManageTeam, canOverseeAdmissions, currentMemberships, recordAdmissionsChange, validDay, verifiedStudentEmail } from './admissions-membership.js';
import { setEventAttendance } from './admissions-scheduling.js';
import { requireCondition } from './validation.js';

function text(value, limit) {
  requireCondition(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= limit, 'Fill in the required details.');
  return value.trim();
}

const managers = ['leader', 'assistant'];
const inScope = (item, scope) => item.teamId === scope.teamId && item.seasonId === scope.seasonId;

function managesEvent(state, user, event, day) {
  if (canManageTeam(state, user, event.teamId, event.seasonId, day)) return true;
  const email = verifiedStudentEmail(user);
  if (!email || !event.published || day < event.start || day > event.end) return false;
  return admissionsData(state).memberships.some(member => member.email === email && member.active && managers.includes(member.role) &&
    inScope(member, event) && event.participants.some(participant => participant.memberId === member.id));
}

export function queueAdmissionsNotice(state, clock, { key, emails, title, message }) {
  if (!emails.length) return;
  const data = state.admissions ??= admissionsData(state);
  const notices = data.notices ??= [];
  const recipients = [...new Set(emails)].sort();
  if (notices.some(notice => notice.key === key)) return;
  notices.push({ id: randomUUID(), key, recipients, title, message, day: clock.day, createdAt: Date.now() });
}

export function userNotices(state, user) {
  const email = verifiedStudentEmail(user);
  if (!email) return [];
  return (admissionsData(state).notices ?? []).filter(notice => notice.recipients.includes(email)).slice(-30).reverse()
    .map(({ id, title, message, day, readBy }) => ({ id, title, message, day, read: (readBy ?? []).includes(email) }));
}

export function markNoticesRead(state, user) {
  const email = verifiedStudentEmail(user);
  requireCondition(email, 'Verified student access required.', 403);
  for (const notice of (admissionsData(state).notices ?? []).filter(item => item.recipients.includes(email)).slice(-30)) {
    const read = notice.readBy ??= [];
    if (!read.includes(email)) read.push(email);
  }
  return { ok: true };
}

export function postAnnouncement(state, user, input, clock) {
  const data = admissionsData(state);
  const office = canOverseeAdmissions(user);
  requireCondition(office || canManageTeam(state, user, input.teamId, input.seasonId, clock.day), 'Team management access required.', 403);
  const { teamId = null, seasonId = null } = input;
  requireCondition((!teamId && !seasonId && office) || (data.teams.some(team => team.id === teamId) &&
    data.seasons.some(season => season.id === seasonId)), 'Choose a valid announcement scope.');
  const title = text(input.title, 100);
  const message = text(input.message, 1500);
  const seasons = new Map(data.seasons.map(season => [season.id, season]));
  const latestByTeam = new Map();
  for (const member of data.memberships) {
    const season = seasons.get(member.seasonId);
    const latest = latestByTeam.get(member.teamId);
    if (season?.start <= clock.day && (!latest || latest.start < season.start)) latestByTeam.set(member.teamId, season);
  }
  const recipients = data.memberships.filter(member => member.active && (office ?
    managers.includes(member.role) && (teamId ? inScope(member, { teamId, seasonId }) : latestByTeam.get(member.teamId)?.id === member.seasonId) :
    inScope(member, { teamId, seasonId }))).map(member => member.email);
  requireCondition(recipients.length, 'No eligible recipients in this scope.', 409);
  const announcements = data.announcements ??= [];
  const duplicate = announcements.find(item => item.actorId === user.id && item.day === clock.day && item.title === title &&
    item.message === message && item.teamId === teamId && item.seasonId === seasonId);
  if (duplicate) return duplicate;
  const announcement = { id: randomUUID(), actorId: user.id, day: clock.day, title, message, teamId, seasonId, leadersOnly: office };
  announcements.push(announcement);
  queueAdmissionsNotice(state, clock, { key: 'announcement:' + announcement.id, emails: recipients, title, message });
  return recordAdmissionsChange(state, user, clock, 'announcement.published', null, announcement);
}

export function saveEvent(state, user, input, clock) {
  const data = admissionsData(state);
  const { teamId, seasonId, start, end, participants, revision, published } = input;
  const previous = input.id ? data.events?.find(item => item.id === input.id && inScope(item, input)) : null;
  const teamManager = canManageTeam(state, user, teamId, seasonId, clock.day);
  requireCondition(teamManager || previous && managesEvent(state, user, previous, clock.day), 'Team management access required.', 403);
  requireCondition(teamManager || (previous.start === start && previous.end === end && published),
    'Keep the published date range for an off-season event.', 409);
  requireCondition(data.teams.some(team => team.id === teamId) && data.seasons.some(season => season.id === seasonId),
    'Choose an existing team and roster season.');
  requireCondition(validDay(start) && validDay(end) && start <= end &&
    Date.parse(end) - Date.parse(start) <= 30 * 864e5 && typeof published === 'boolean', 'Choose dates spanning up to 31 days.');
  const name = text(input.name, 100);
  const location = text(input.location, 140);
  const eligible = new Map(data.memberships.filter(member => member.active && inScope(member, input)).map(member => [member.id, member]));
  requireCondition(Array.isArray(participants) && participants.length <= 250 &&
    participants.every(item => item && eligible.has(item.memberId)), 'Choose participants from the team roster.');
  requireCondition(new Set(participants.map(item => item.memberId)).size === participants.length, 'A member can appear once per event.');
  const clean = participants.map(({ memberId, task = '' }) => {
    requireCondition(typeof task === 'string' && task.length <= 100, 'Enter an event task up to 100 characters.');
    return { memberId, task: task.trim() };
  });
  const events = data.events ??= [];
  requireCondition(!input.id || previous, 'Event not found.', 404);
  requireCondition((previous?.revision ?? 0) === revision, 'Event changed. Reload and try again.', 409);
  requireCondition(!previous?.attendanceDays.length || (previous.start === start && previous.end === end && published),
    'Keep dates and publication status for events with recorded attendance.', 409);
  const event = { id: previous?.id ?? randomUUID(), teamId, seasonId, name, location, start, end,
    participants: clean, revision: revision + 1, published, attendanceDays: previous?.attendanceDays ?? [] };
  if (previous) events[events.indexOf(previous)] = event;
  else events.push(event);
  const changes = !previous?.published || previous.name !== name || previous.location !== location || previous.start !== start ||
    previous.end !== end || JSON.stringify(previous.participants) !== JSON.stringify(clean);
  if (published && changes) {
    queueAdmissionsNotice(state, clock, { key: 'event:' + event.id + ':' + event.revision,
      emails: participants.map(item => eligible.get(item.memberId).email), title: 'Admissions event', message: name + ' · ' + start + ' · ' + location });
  }
  return recordAdmissionsChange(state, user, clock, 'event.saved', previous, event);
}

export function recordEventDay(state, user, input, clock) {
  const data = admissionsData(state);
  const event = data.events?.find(item => item.id === input.id);
  requireCondition(event && managesEvent(state, user, event, clock.day), 'Event management access required.', 403);
  requireCondition(event.published && validDay(input.day) && input.day >= event.start && input.day <= event.end &&
    input.day <= clock.day, 'Choose a work date for this published event.');
  requireCondition(event.revision === input.revision, 'Event changed. Reload and try again.', 409);
  const available = new Map(event.participants.map(item => [item.memberId, item]));
  requireCondition(Array.isArray(input.members) && new Set(input.members).size === input.members.length &&
    input.members.every(id => available.has(id)), 'Choose distinct event participants.');
  const attendanceDays = event.attendanceDays.filter(item => item.day !== input.day);
  const previousDay = event.attendanceDays.find(item => item.day === input.day);
  const members = new Map(data.memberships.map(member => [member.id, member]));
  for (const id of new Set([...(previousDay?.members ?? []), ...input.members])) {
    setEventAttendance(data, members.get(id), input.day, event, input.members.includes(id) ? available.get(id).task : null);
  }
  attendanceDays.push({ day: input.day, members: input.members });
  const next = { ...event, attendanceDays, revision: event.revision + 1 };
  data.events[data.events.indexOf(event)] = next;
  return recordAdmissionsChange(state, user, clock, 'event.attendance', event, next);
}

export function communicationsOverview(state, user, clock) {
  const data = admissionsData(state);
  const email = verifiedStudentEmail(user);
  const own = data.memberships.filter(member => member.email === email);
  const membership = own.filter(member => member.active);
  const managed = item => managesEvent(state, user, item, clock.day);
  const names = new Map(data.memberships.map(member => [member.id, member.name]));
  requireCondition(canOverseeAdmissions(user) || own.length, 'Admissions membership required.', 403);
  return {
    notices: userNotices(state, user),
    announcements: (data.announcements ?? []).filter(item => item.actorId === user.id || canOverseeAdmissions(user)),
    events: (data.events ?? []).filter(event => managed(event) ||
      (event.published && event.participants.some(participant => membership.some(member => member.id === participant.memberId))))
      .map(event => managed(event) ? { ...event, managed: true,
        participants: event.participants.map(participant => ({ ...participant, name: names.get(participant.memberId) })) } : {
        ...event, participants: event.participants.filter(participant => membership.some(member => member.id === participant.memberId)),
        attendanceDays: [],
      }),
    canPost: canOverseeAdmissions(user) || currentMemberships(state, user, clock.day).some(member => managers.includes(member.role)),
  };
}
