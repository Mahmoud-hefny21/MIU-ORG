import { admissionsData, canOverseeAdmissions, canRunDay, currentMemberships, operationalDay } from './admissions-membership.js';
export { operationalDay };
import { operationalCapabilities, taskTools } from './admissions-scheduling.js';

const capabilityRooms = { room_007: 'Room 007', room_oob: 'Room OOB' };
const roomForCapability = capability => capabilityRooms[capability] ??
  (typeof capability === 'string' && capability.startsWith('room:') ? capability.slice(5) : null);

// Tools come only from the tools the leader switched on for today's published tasks:
// - desk → edit visits, move visitors between rooms, every room (and scanning)
// - scan → check in booked visitors; walk_in → register visitors without a booking
// - a room tool → that room's handoffs and file preparation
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
    if (!canRunDay(state, user, task.teamId, task.seasonId, day)) continue;
    for (const room of taskTools(task).map(roomForCapability)) if (room) teamRooms.add(room);
  }
  const memberIds = new Set(currentMemberships(state, user, grantDay).map(member => member.id));
  const onTask = (data.schedules ?? []).some(schedule => schedule.day === grantDay &&
    schedule.published?.some(assignment => memberIds.has(assignment.memberId)));
  const desk = oversight || grants.has('desk');
  const canWalkIn = oversight || grants.has('walk_in');
  const outside = desk || grants.has('scan');
  const canSee = room => desk || personalRooms.has(room) || teamRooms.has(room);
  return {
    outside, desk, canSee, canWalkIn, oversight, personalRooms, teamRooms,
    // Any usher on a task today, room ushers included, can move a visitor's booking to another day.
    canReschedule: oversight || onTask,
    available: outside || canWalkIn || user.role === 'registrar' || personalRooms.size > 0 || teamRooms.size > 0,
    canPrepare: room => oversight || personalRooms.has(room),
  };
}

export function roomTeamScope(state, user, room, day) {
  const data = admissionsData(state);
  const own = currentMemberships(state, user, day);
  const candidates = (data.tasks ?? []).filter(task => taskTools(task).some(tool => roomForCapability(tool) === room) &&
    own.some(member => member.teamId === task.teamId && member.seasonId === task.seasonId));
  const scopes = new Map(candidates.map(({ teamId, seasonId }) => [teamId + ':' + seasonId, { teamId, seasonId }]));
  return scopes.size === 1 ? [...scopes.values()][0] : null;
}
