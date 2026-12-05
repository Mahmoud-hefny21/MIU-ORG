import { admissionsData, canManageTeam, canOverseeAdmissions, currentMemberships } from './admissions-membership.js';
import { operationalCapabilities } from './admissions-scheduling.js';

const legacyRooms = { inside_007: 'Room 007', inside_oob: 'Room OOB' };
export const capabilityRooms = { room_007: 'Room 007', room_oob: 'Room OOB' };
export const roomForCapability = capability => capabilityRooms[capability] ??
  (typeof capability === 'string' && capability.startsWith('room:') ? capability.slice(5) : null);

export function operationsAccess(state, user, clock) {
  const { day, minute } = clock;
  const data = admissionsData(state);
  const grantDay = minute < (data.operationalDayStart ?? 0) ?
    new Date(Date.parse(day) - 864e5).toISOString().slice(0, 10) : day;
  const grants = operationalCapabilities(state, user, grantDay);
  const cutover = state.admissions?.assignmentOnly === true;
  const personalRooms = new Set([...grants].map(roomForCapability).filter(Boolean));
  if (!cutover && Object.hasOwn(legacyRooms, user.role)) personalRooms.add(legacyRooms[user.role]);
  const oversight = canOverseeAdmissions(user);
  const teamRooms = new Set();
  for (const task of data.tasks ?? []) {
    const room = roomForCapability(task.capability);
    if (room && canManageTeam(state, user, task.teamId, task.seasonId, day)) {
      teamRooms.add(room);
    }
  }
  const outside = oversight || grants.has('outside') || (!cutover && user.role === 'outside');
  const memberIds = new Set(currentMemberships(state, user, grantDay).map(member => member.id));
  const canWalkIn = oversight || (data.schedules ?? []).some(schedule =>
    schedule.day === grantDay && schedule.published?.some(assignment => memberIds.has(assignment.memberId)));
  const canSee = room => outside || personalRooms.has(room) || teamRooms.has(room);
  return {
    outside, canSee, canWalkIn, oversight, personalRooms, teamRooms,
    available: outside || canWalkIn || user.role === 'registrar' || personalRooms.size > 0 || teamRooms.size > 0,
    canPrepare: room => oversight || personalRooms.has(room),
  };
}

export function roomTeamScope(state, user, room, day) {
  const data = admissionsData(state);
  const own = currentMemberships(state, user, day);
  const candidates = (data.tasks ?? []).filter(task => roomForCapability(task.capability) === room &&
    own.some(member => member.teamId === task.teamId && member.seasonId === task.seasonId));
  const scopes = new Map(candidates.map(({ teamId, seasonId }) => [teamId + ':' + seasonId, { teamId, seasonId }]));
  return scopes.size === 1 ? [...scopes.values()][0] : null;
}
