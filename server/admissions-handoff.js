import { randomUUID } from 'node:crypto';
import { admissionsData, canOverseeAdmissions, canRunDay, recordAdmissionsChange } from './admissions-membership.js';
import { operationsAccess, roomTeamScope } from './admissions-operation-access.js';
import { requireCondition, services } from './queue.js';
import { facultyName, isMiuId, normalizeMiuId } from '../src/miu-id.js';

const activeStatuses = ['pending', 'searching', 'found'];
const transitions = { searching: ['found', 'not_found', 'cancelled'], found: ['delivered', 'not_found', 'cancelled'] };
const fieldLimits = { studentId: 30, firstName: 80, secondName: 80, major: 100, faculty: 100, purpose: 160 };

export function updateVisitDetails(ticket, input) {
  requireCondition(input && typeof input === 'object' && !Array.isArray(input), 'Provide visit details.');
  const details = {};
  for (const [key, max] of Object.entries(fieldLimits)) {
    const value = input[key];
    if (value === undefined) continue;
    requireCondition(typeof value === 'string' && value.trim().length <= max, 'Enter valid visit details.');
    details[key] = value.trim();
  }
  if (details.studentId) details.studentId = normalizeMiuId(details.studentId);
  requireCondition(!details.studentId || isMiuId(details.studentId) || /^\d+$/.test(details.studentId),
    'Enter the MIU ID as year/ID, for example 2024/06700.');
  if (details.faculty) details.faculty = facultyName(details.faculty);
  const [firstName, ...otherNames] = (ticket.name ?? '').split(/\s+/);
  ticket.visit = { firstName, secondName: otherNames.join(' '), ...ticket.visit, ...details };
  if (details.firstName !== undefined || details.secondName !== undefined) {
    const names = [ticket.visit.firstName, ticket.visit.secondName].filter(Boolean);
    if (names.length) ticket.name = names.join(' ');
  }
  ticket.visitRevision = (ticket.visitRevision ?? 0) + 1;
  return ticket;
}

export function operationalTicket(ticket) {
  const [firstName, secondName] = (ticket.name || '').split(/\s+/);
  return {
    id: ticket.id, label: ticket.label, name: ticket.name, room: ticket.room, visitRevision: ticket.visitRevision ?? 0,
    education: ticket.education, note: ticket.note, handoff: ticket.handoff, status: ticket.status,
    checkedInAt: ticket.checkedInAt, calledAt: ticket.calledAt ?? null, startedAt: ticket.startedAt ?? null, recalledAt: ticket.recalledAt ?? null,
    priorityOrder: ticket.priorityOrder ?? null, service: ticket.service, serviceCode: ticket.serviceCode ?? services[ticket.service]?.prefix,
    fileRequirement: ticket.fileRequirement ?? null,
    visit: { firstName, secondName, ...ticket.visit },
  };
}

export function visibleFileRequests(state, user, clock, tickets) {
  const data = admissionsData(state);
  const access = operationsAccess(state, user, clock);
  const visibleIds = new Set(tickets.map(ticket => ticket.id));
  const canManage = request => canOverseeAdmissions(user) ||
    Boolean(request.teamId && canRunDay(state, user, request.teamId, request.seasonId, clock.day));
  return (data.fileRequests ?? []).filter(request =>
    request.day === clock.day && (canManage(request) ||
      (visibleIds.has(request.ticketId) && access.canPrepare(request.room))))
    .map(request => ({
      ...request, canManage: canManage(request),
      canProgress: request.claimantId === user.id || canOverseeAdmissions(user),
    }));
}

export function requestFile(state, user, id, clock) {
  const ticket = state.tickets.find(item => item.id === id && item.day === clock.day && item.handoff &&
    ['checked_in', 'called', 'skipped'].includes(item.status));
  const access = operationsAccess(state, user, clock);
  requireCondition(ticket && access.canPrepare(ticket.room), 'Handoff unavailable.', 404);
  const data = state.admissions ??= admissionsData(state);
  const requests = data.fileRequests ??= [];
  const requirement = ticket.fileRequirement || 'physical file';
  requireCondition(!requests.some(request => request.ticketId === id && request.requirement === requirement &&
    activeStatuses.includes(request.status)), 'An active file request already exists for this student.', 409);
  const request = {
    id: randomUUID(), ticketId: id, day: clock.day, room: ticket.room, status: 'pending', requirement,
    label: ticket.label, name: ticket.name, studentId: ticket.visit?.studentId ?? null, major: ticket.visit?.major ?? null,
    faculty: ticket.visit?.faculty ?? null, requesterId: user.id, requestedAt: Date.now(), claimantId: null,
    ...roomTeamScope(state, user, ticket.room, clock.day),
  };
  requests.push(request);
  return recordAdmissionsChange(state, user, clock, 'file.requested', null, request);
}

export function updateFileRequest(state, user, id, status, clock) {
  const requests = admissionsData(state).fileRequests ?? [];
  const previous = requests.find(request => request.id === id);
  requireCondition(previous && (canOverseeAdmissions(user) ||
    (previous.teamId && canRunDay(state, user, previous.teamId, previous.seasonId, clock.day))), 'File request not found.', 404);
  const claim = previous.status === 'pending' && status === 'searching';
  const cancelPending = previous.status === 'pending' && status === 'cancelled';
  requireCondition(claim || cancelPending || (previous.claimantId === user.id || canOverseeAdmissions(user)) &&
    transitions[previous.status]?.includes(status), 'File request has already changed or is assigned to another leader.', 409);
  const next = { ...previous, status, claimantId: claim ? user.id : previous.claimantId, updatedAt: Date.now() };
  requests[requests.indexOf(previous)] = next;
  return recordAdmissionsChange(state, user, clock, 'file.updated', previous, next);
}

export function cancelMovedFileRequests(state, user, ticket, previousRoom, previousRequirement, clock) {
  if (ticket.room === previousRoom && ticket.fileRequirement === previousRequirement) return;
  const requests = admissionsData(state).fileRequests ?? [];
  for (const [index, previous] of requests.entries()) {
    if (previous.ticketId !== ticket.id || !activeStatuses.includes(previous.status)) continue;
    const next = { ...previous, status: 'cancelled', updatedAt: Date.now() };
    requests[index] = next;
    recordAdmissionsChange(state, user, clock, 'file.cancelled_after_transfer', previous, next);
  }
}
