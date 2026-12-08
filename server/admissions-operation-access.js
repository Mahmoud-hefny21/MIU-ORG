import { admissionsData, canOverseeAdmissions, canRunDay, currentMemberships, operationalDay } from './admissions-membership.js';
export { operationalDay };
import { operationalCapabilities } from './admissions-scheduling.js';

const capabilityRooms = { room_007: 'Room 007', room_oob: 'Room OOB' };
const roomForCapability = capability => capabilityRooms[capability] ??
  (typeof capability === 'string' && capability.startsWith('room:') ? capability.slice(5) : null);

// Tools come only from today's published tasks (or a leader's cover grant):
// - any published task → check-in and walk-in
// - a room task → that room's handoffs and file preparation
// - no task → no tools
export function operationsAccess(state, user, clock) {
  const { day } = clock;
  const data = admissionsData(state);
  const grantDay = operationalDay(state, clock);
  const grants = operationalCapabilities(state, user, grantDay);
  const personalRooms = new Set([...grants].map(roomForCapability).filter(Boolean));
  const oversight = canOverseeAdmissions(user);
  const teamRooms = new Set();
  for (const task of data.tasks ?? []) {
    const room = roomForCapability(task.capability);
    if (room && canRunDay(state, user, task.teamId, task.seasonId, day)) teamRooms.add(room);
  }
  const memberIds = new Set(currentMemberships(state, user, grantDay).map(member => member.id));
  const onTask = (data.schedules ?? []).some(schedule =>
    schedule.day === grantDay && schedule.published?.some(assignment => memberIds.has(assignment.memberId)));
  // desk: the dedicated Outside task (or cover) sees every room and can edit visits and move people between rooms.
  const desk = oversight || grants.has('outside');
  const canWalkIn = oversight || onTask;
  const outside = desk || onTask;
  const canSee = room => desk || personalRooms.has(room) || teamRooms.has(room);
  return {
    outside, desk, canSee, canWalkIn, oversight, personalRooms, teamRooms,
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
