import { randomUUID } from 'node:crypto';
import { tokenToCodeHex } from './qr.js';
import { scheduleRingCode } from '../src/circle-schedule.js';
import { canBookPhysical, defaultSettings, getService, rooms, services, serviceRoom } from './service-catalog.js';
import { allocateQueueNumber } from './queue-numbering.js';
import { requireCondition } from './validation.js';

export { requireCondition, rooms, services };
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function cairoNow(date = new Date()) {
  const parts = Object.fromEntries(clock.formatToParts(date).map(({ type, value }) => [type, value]));
  return { day: [parts.year, parts.month, parts.day].join('-'), minute: +parts.hour * 60 + +parts.minute };
}

export function initialState() {
  return {
    settings: Object.fromEntries(Object.keys(services).map(key => [key, { start: '08:30', end: '15:00', capacity: 8 }])),
    activeStaff: Object.fromEntries(Object.keys(services).map(key => [key, {}])),
    tickets: [],
  };
}

const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeLabel = value => [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, '0')).join(':');
const dayTickets = (state, service, day) => state.tickets.filter(ticket => ticket.service === service && ticket.day === day);
const inactiveTicket = ticket => ['replaced', 'cancelled'].includes(ticket.status);
const activeDayTickets = (state, service, day) => dayTickets(state, service, day).filter(ticket => !inactiveTicket(ticket));

export function uniqueToken(state, generate = randomUUID) {
  const usedCodes = new Set(state.tickets.flatMap(ticket => [
    ...(ticket.token ? [tokenToCodeHex(ticket.token)] : []),
    ...(ticket.retiredQrCodes ?? []),
  ]));
  for (let attempt = 0; attempt < 128; attempt++) {
    const token = generate();
    if (!usedCodes.has(tokenToCodeHex(token))) return token;
  }
  requireCondition(false, 'A unique QR pass could not be issued. Try again.', 503);
}

function replaceTicketQr(state, ticket) {
  const token = uniqueToken(state);
  if (ticket.token) (ticket.retiredQrCodes ??= []).push(tokenToCodeHex(ticket.token));
  ticket.token = token;
}

export function hasTurnPassed(state, ticket) {
  return queueItems(state, ticket.service, ticket.day, ticket.numberScope ? ticket.room : null).some(item =>
    ['called', 'completed'].includes(item.status) && comparePriority(item, ticket) > 0);
}

export function canRebookMissed(state, ticket, now = cairoNow()) {
  if (!ticket || ticket.status !== 'booked') return false;
  const windowEnded = now.day === ticket.day && now.minute >= minutes(ticket.end);
  return windowEnded && hasTurnPassed(state, ticket);
}

function bookingsOnOtherDays(state, user, key, day, now) {
  return state.tickets.filter(ticket => ticket.accountId === user.id && ticket.service === key &&
    ticket.status === 'booked' && ticket.day >= now.day && ticket.day !== day);
}

export function dayBookingState(state, user, key, day, now = cairoNow()) {
  const existing = activeDayTickets(state, key, day).find(ticket => ticket.accountId === user.id);
  if (!existing) {
    const previous = bookingsOnOtherDays(state, user, key, day, now);
    return previous.length ? { status: 'change_day', previous: previous.map(({ day, label }) => ({ day, label })) } : { status: 'available' };
  }
  if (existing.status === 'booked') {
    if (canRebookMissed(state, existing, now)) {
      return { status: 'rebook_missed', ticketId: existing.id, label: existing.label, start: existing.start, end: existing.end };
    }
    const windowEnded = now.day === existing.day && now.minute >= minutes(existing.end);
    return {
      status: 'active_exists',
      ticketId: existing.id,
      label: existing.label,
      start: existing.start,
      end: existing.end,
      room: existing.room,
      ticketStatus: existing.status,
      reason: windowEnded
        ? 'Your queue turn has not passed yet. Check in for your original reservation or wait until your turn passes to rebook.'
        : 'You already have an active reservation. Show this ticket to an usher or service staff if you need to change your arrival time.',
    };
  }
  if (['checked_in', 'called', 'skipped'].includes(existing.status)) {
    return {
      status: 'active_exists',
      ticketId: existing.id,
      label: existing.label,
      start: existing.start,
      end: existing.end,
      room: existing.room,
      ticketStatus: existing.status,
      reason: 'You are already checked in for this service on this date.',
    };
  }
  return {
    status: 'active_exists',
    ticketId: existing.id,
    label: existing.label,
    start: existing.start,
    end: existing.end,
    room: existing.room,
    ticketStatus: existing.status,
    reason: 'You have already completed this service on this date.',
  };
}

export function bookingDays(clock) {
  const days = [clock];
  for (let offset = 1; offset <= 2; offset++) {
    const next = new Date(clock.day + 'T00:00:00Z');
    next.setUTCDate(next.getUTCDate() + offset);
    days.push({ day: next.toISOString().slice(0, 10), minute: 0 });
  }
  return days;
}

export function updateSettings(state, key, { start, end, capacity }, clock = cairoNow()) {
  const valid = value => typeof value === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);
  requireCondition(getService(state, key) && valid(start) && valid(end) && minutes(end) - minutes(start) >= 30 &&
    Number.isInteger(capacity) && capacity >= 1 && capacity <= 100, 'Enter valid hours and capacity (1–100).');
  const existing = bookingDays(clock).flatMap(({ day }) => activeDayTickets(state, key, day));
  const used = new Map();
  for (const ticket of existing) {
    const offset = minutes(ticket.start) - minutes(start);
    const window = ticket.day + ' ' + ticket.start;
    const count = (used.get(window) || 0) + 1;
    requireCondition(offset >= 0 && offset % 30 === 0 && minutes(ticket.end) <= minutes(end) && count <= capacity,
      'These settings would affect existing reservations.', 409);
    used.set(window, count);
  }
  state.settings[key] = { start, end, capacity };
  return state.settings[key];
}

export function availability(state, key, { day, minute }) {
  const { start, end, capacity } = state.settings[key] ?? defaultSettings;
  if (!canBookPhysical(getService(state, key))) return [];
  const booked = activeDayTickets(state, key, day);
  const slots = [];
  for (let startAt = minutes(start); startAt + 30 <= minutes(end); startAt += 30) {
    const startTime = timeLabel(startAt);
    const remaining = Math.max(0, capacity - booked.filter(ticket => ticket.start === startTime).length);
    slots.push({ start: startTime, end: timeLabel(startAt + 30), remaining: startAt >= minute ? remaining : 0 });
  }
  return slots;
}

export function activeStaffList(state, key, room = null, day) {
  const map = state.activeStaff?.[key];
  if (!map || typeof map !== 'object') return [];
  return Object.values(map).filter(member => (!day || !member.day || member.day === day) && (!room || !member.room || member.room === room));
}

export function setStaffDuty(state, key, user, active, timestamp = Date.now(), room = null, day) {
  requireCondition(getService(state, key), 'Unknown service.', 404);
  if (!state.activeStaff || typeof state.activeStaff !== 'object') state.activeStaff = {};
  if (!state.activeStaff[key] || typeof state.activeStaff[key] !== 'object') state.activeStaff[key] = {};
  if (active) {
    state.activeStaff[key][user.id] = { id: user.id, name: user.display_name || user.name || 'Staff', since: timestamp, room, day };
  } else {
    delete state.activeStaff[key][user.id];
  }
  return activeStaffList(state, key, null, day);
}

export function queueItems(state, key, day, room = null) {
  return dayTickets(state, key, day).filter(item => !room || item.room === room);
}

function comparePriority(a, b) {
  return (a.priorityOrder ?? a.number) - (b.priorityOrder ?? b.number);
}

export function queueStatus(state, key, day, ticket, room = ticket?.numberScope ? ticket.room : null) {
  const tickets = queueItems(state, key, day, room);
  const current = tickets.filter(item => item.status === 'called');
  const waiting = tickets.filter(item => item.status === 'checked_in');
  const completed = tickets.filter(item => item.finishedAt && item.calledAt);
  const sample = completed.slice(-20);
  const average = sample.length ? sample.reduce((sum, item) => sum + (item.finishedAt - item.calledAt), 0) / sample.length / 60_000 : 5;
  const staffWorking = activeStaffList(state, key, room, day).length;
  const active = !ticket || ['booked', 'checked_in'].includes(ticket.status);
  const ahead = active ? waiting.filter(item => !ticket || comparePriority(item, ticket) < 0).length + current.length : 0;
  return {
    peopleAhead: ahead,
    estimatedMinutes: Math.ceil((ahead * average) / Math.max(1, staffWorking)),
    nowServing: current.map(item => item.label).join(', ') || null,
    staffWorking,
  };
}

export function reserve(state, user, key, input, clock = cairoNow(), timestamp = Date.now()) {
  const service = getService(state, key);
  const effectiveRole = ['outside', 'inside_007', 'inside_oob'].includes(user.role) ? 'student' : user.role;
  requireCondition(service?.role === effectiveRole, 'Service unavailable for this account.', 403);
  requireCondition(typeof input.requestId === 'string' && /^[a-f0-9-]{36}$/i.test(input.requestId), 'Invalid reservation request.');
  const booked = dayTickets(state, key, input.day);
  const existing = state.tickets.find(ticket => ticket.accountId === user.id && ticket.day === input.day &&
    (ticket.reservedService ?? ticket.service) === key && ticket.requestId === input.requestId);
  if (existing) return existing;
  requireCondition(!state.adminControls?.onlineBookings, 'New online bookings are temporarily paused.', 409);
  requireCondition(canBookPhysical(service), 'This service is unavailable for physical booking.', 409);
  const bookingDay = bookingDays(clock).find(({ day }) => day === input.day);
  requireCondition(bookingDay, 'You can book for today or up to 2 days ahead.', 409);
  requireCondition(key !== 'registrar' || (typeof input.education === 'string' && Object.hasOwn(rooms, input.education)),
    'Select your educational system.');
  const slot = availability(state, key, bookingDay).find(item => item.start === input.start);
  requireCondition(slot?.remaining, 'This window is no longer available. Select another time.', 409);

  const previous = booked.find(ticket => ticket.accountId === user.id && !inactiveTicket(ticket));
  if (previous) {
    if (previous.status === 'booked') {
      const windowEnded = clock.day === previous.day && clock.minute >= minutes(previous.end);
      const turnPassed = hasTurnPassed(state, previous);
      requireCondition(
        windowEnded && turnPassed,
        windowEnded
          ? 'Your queue turn has not passed yet. Check in for your original reservation or wait until your turn passes to rebook.'
          : 'You already have an active reservation for this service on this date. Rebooking is available only after your arrival window ends and your queue turn passes.',
        409,
      );
    } else if (['checked_in', 'called', 'skipped'].includes(previous.status)) {
      requireCondition(false, 'You are already checked in for this service on this date.', 409);
    } else {
      requireCondition(false, 'You have already completed this service on this date.', 409);
    }
  }

  const room = serviceRoom({ ...service, educationRouting: key === 'registrar' }, input);
  const firstNames = user.display_name?.trim().split(/\s+/) ?? [];
  const visit = {
    firstName: firstNames[0] ?? '', secondName: firstNames[1] ?? '',
    ...(typeof input.faculty === 'string' && { faculty: input.faculty.trim().slice(0, 100) }),
    ...(typeof input.major === 'string' && { major: input.major.trim().slice(0, 100) }),
  };
  const ticket = {
    id: randomUUID(), token: uniqueToken(state), requestId: input.requestId, accountId: user.id,
    createdAt: timestamp,
    name: user.display_name, service: key, ...allocateQueueNumber(state, key, service, room, bookingDay.day),
    day: bookingDay.day, start: slot.start, end: slot.end,
    room, serviceCode: service.code, fileRequirement: service.fileRequirement, visit, priorityOrder: state.tickets.length + 1,
    education: key === 'registrar' ? input.education : null, status: 'booked', handoff: null,
  };
  const replaced = bookingsOnOtherDays(state, user, key, input.day, clock);
  if (previous) replaced.unshift(previous);
  for (const old of replaced) {
    old.status = 'replaced';
    old.replacedAt = timestamp;
    old.replacedBy = ticket.id;
  }
  if (replaced.length) ticket.replaces = replaced[0].id;
  state.tickets.push(ticket);
  return ticket;
}

function findTicketByCode(state, rawCode, day = null) {
  const normalized = String(rawCode || '').trim().toLowerCase();
  if (!normalized) return null;
  const pool = day ? state.tickets.filter(item => item.day === day) : state.tickets;
  // 1. Exact full token match
  const byToken = pool.find(item => item.token?.toLowerCase() === normalized);
  if (byToken) return byToken;
  // 2. 12-hex circular MIU code match
  const circle = /^([a-f0-9]{12})(?:\.([a-f0-9]{10}))?$/.exec(normalized);
  if (circle) {
    const [, code, schedule] = circle;
    requireCondition(!state.tickets.some(item => item.retiredQrCodes?.includes(code)),
      'This QR pass is no longer active. Open the updated ticket.', 409);
    const matches = state.tickets.filter(item => item.token && tokenToCodeHex(item.token) === code);
    requireCondition(matches.length <= 1, 'This QR pass could not be matched uniquely. Enter the ticket number.', 409);
    const [byCircle] = matches;
    if (byCircle) {
      requireCondition(!schedule || scheduleRingCode(code, byCircle) === schedule,
        'This QR pass has an old arrival window. Open the updated ticket.', 409);
      return !day || byCircle.day === day ? byCircle : null;
    }
  }
  // 3. Manual booking label match (e.g., A001, R001, F001) — prefer today's active/latest ticket
  const labelMatches = pool.filter(item => item.label?.toLowerCase() === normalized);
  if (!labelMatches.length) return null;
  return labelMatches.find(item => !inactiveTicket(item)) || labelMatches.at(-1);
}

export function rescheduleReservation(state, ticket, input, now) {
  requireCondition(ticket.status === 'booked' && ticket.day >= now.day, 'Only upcoming, unchecked-in reservations can be changed.', 409);
  requireCondition(ticket.day === input.originalDay && ticket.start === input.originalStart, 'This reservation changed. Look it up again.', 409);
  const day = bookingDays(now).find(item => item.day === input.day);
  requireCondition(day, 'Select today or one of the next two days.', 409);
  if (ticket.day === day.day && ticket.start === input.start) return ticket;
  const slot = availability(state, ticket.service, day).find(item => item.start === input.start);
  requireCondition(slot?.remaining, 'This arrival window is no longer available.', 409);
  requireCondition(!ticket.accountId || !activeDayTickets(state, ticket.service, day.day).some(item =>
    item.id !== ticket.id && item.accountId === ticket.accountId), 'This visitor already has a reservation for this service on that date.', 409);
  if (ticket.day !== day.day) {
    const number = allocateQueueNumber(state, ticket.service, getService(state, ticket.service), ticket.room, day.day);
    replaceTicketQr(state, ticket);
    (ticket.numberHistory ??= []).push({ room: ticket.room, number: ticket.number, label: ticket.label,
      numberScope: ticket.numberScope, service: ticket.service, day: ticket.day });
    Object.assign(ticket, number);
  }
  Object.assign(ticket, { day: day.day, start: slot.start, end: slot.end });
  return ticket;
}

export function lookupTicket(state, token, clock = cairoNow(), accounts = []) {
  const ticket = findTicketByCode(state, token, clock.day) || findTicketByCode(state, token);
  requireCondition(ticket, 'No MIU Smart Queue booking matched this QR code.', 404);
  const account = accounts.find(item => item.id === ticket.accountId);
  const isToday = ticket.day === clock.day;
  const isLate = isToday && clock.minute >= minutes(ticket.end);
  return {
    id: ticket.id,
    label: ticket.label,
    name: ticket.name,
    role: account?.role || services[ticket.service]?.role || null,
    contact: account?.email || account?.username || null,
    service: ticket.service,
    serviceName: getService(state, ticket.service)?.name || ticket.service,
    day: ticket.day,
    start: ticket.start,
    end: ticket.end,
    room: ticket.room,
    education: ticket.education,
    visit: ticket.visit ?? null,
    fileRequirement: ticket.fileRequirement ?? null,
    status: ticket.status,
    isToday,
    isLate,
    checkedInAt: ticket.checkedInAt || null,
    admittedLate: Boolean(ticket.admittedLate),
    replacedAt: ticket.replacedAt || null,
  };
}

export function checkIn(state, token, note, clock = cairoNow(), { admitLate = false, timestamp = Date.now() } = {}) {
  const ticket = findTicketByCode(state, token, clock.day);
  requireCondition(ticket, 'No ticket for today matched this code.', 404);
  requireCondition(ticket.status !== 'replaced', 'This ticket was replaced by a newer reservation and cannot be used for check-in.', 409);
  requireCondition(ticket.status !== 'cancelled', 'This reservation was cancelled and cannot be used for check-in.', 409);
  requireCondition(ticket.status === 'booked', 'This ticket has already been checked in.', 409);
  const isLate = clock.minute >= minutes(ticket.end);
  if (isLate && !admitLate) {
    throw Object.assign(
      new Error('This reservation’s arrival window has ended. Choose Admit late arrival to add them to the live queue.'),
      {
        status: 409,
        code: 'LATE_ARRIVAL',
        ticket: { label: ticket.label, name: ticket.name, room: ticket.room, start: ticket.start, end: ticket.end },
      },
    );
  }
  ticket.status = 'checked_in';
  ticket.checkedInAt = timestamp;
  ticket.note = note;
  if (isLate) ticket.admittedLate = true;
  ticket.handoff = 'received';
  return ticket;
}

export function currentStaffTicket(tickets, staffId) {
  return tickets.find(ticket => ticket.status === 'called' && ticket.staffId === staffId) ||
    tickets.find(ticket => ticket.status === 'called' && !ticket.staffId);
}

export function callNext(state, key, expectedId, clock = cairoNow(), timestamp = Date.now(), { staffId, room } = {}) {
  const tickets = queueItems(state, key, clock.day, room);
  const current = currentStaffTicket(tickets, staffId);
  requireCondition((current?.id || null) === expectedId, 'Queue changed. Refresh before calling the next ticket.', 409);
  const gate = getService(state, key)?.waitForFile;
  const next = tickets.filter(ticket => ticket.status === 'checked_in' &&
    (!gate || !ticket.fileRequirement || ticket.handoff === 'ready')).sort(comparePriority)[0];
  requireCondition(current || next, 'There are no checked-in tickets.', 409);
  if (current) Object.assign(current, { status: 'completed', finishedAt: timestamp });
  if (next) Object.assign(next, { status: 'called', calledAt: timestamp, staffId, callNoticeId: randomUUID() });
  return next || null;
}

export function changeQueuePosition(state, key, id, action, staffId, clock, room) {
  const ticket = queueItems(state, key, clock.day, room).find(item => item.id === id);
  requireCondition(ticket, 'Queue entry unavailable.', 404);
  const ownCall = ticket.status === 'called' && (!ticket.staffId || ticket.staffId === staffId);
  const target = action === 'skip' && (ticket.status === 'checked_in' || ownCall) ? 'skipped' :
    action === 'return' && ticket.status === 'skipped' ? 'checked_in' :
      action === 'complete' && ownCall ? 'completed' : null;
  requireCondition(target, 'This queue entry changed or is assigned to another staff member.', 409);
  const previous = { status: ticket.status, staffId: ticket.staffId, at: Date.now() };
  (ticket.queueHistory ??= []).push(previous);
  ticket.status = target;
  if (target === 'completed') ticket.finishedAt = previous.at;
  else {
    delete ticket.staffId;
    delete ticket.calledAt;
  }
  return ticket;
}

export function walkIn(state, actor, key, input, clock, accountId = null) {
  const service = getService(state, key);
  requireCondition(canBookPhysical(service), 'This service is unavailable for a walk-in.', 409);
  requireCondition(typeof input.requestId === 'string' && /^[a-f0-9-]{36}$/i.test(input.requestId), 'Invalid reservation request.');
  const existing = state.tickets.find(item => item.walkInBy === actor.id && item.requestId === input.requestId);
  if (existing) return existing;
  requireCondition(!state.adminControls?.walkIns, 'New walk-ins are temporarily paused.', 409);
  const { firstName, secondName, purpose, studentId } = input.visit;
  requireCondition(firstName && purpose, 'Enter the visitor name and visit purpose.');
  const education = input.education || null;
  requireCondition(key !== 'registrar' || Object.hasOwn(rooms, education), 'Select your educational system.');
  requireCondition(!state.tickets.some(ticket => ticket.day === clock.day && ticket.service === key &&
    (accountId && ticket.accountId === accountId || studentId && ticket.visit?.studentId === studentId) &&
    ['booked', 'checked_in', 'called', 'skipped'].includes(ticket.status)), 'An active booking already exists for this visitor and service.', 409);
  const room = serviceRoom({ ...service, educationRouting: key === 'registrar' }, { ...input.visit, education });
  const start = timeLabel(clock.minute);
  const end = timeLabel(Math.min(clock.minute + 30, 1439));
  const ticket = {
    id: randomUUID(), token: uniqueToken(state), name: [firstName, secondName].filter(Boolean).join(' '),
    ...allocateQueueNumber(state, key, service, room, clock.day), accountId, requestId: input.requestId, walkInBy: actor.id,
    priorityOrder: state.tickets.length + 1, day: clock.day, start, end, room, education,
    service: key, serviceCode: service.code, fileRequirement: service.fileRequirement, visit: input.visit,
    status: 'checked_in', createdAt: Date.now(), checkedInAt: Date.now(), handoff: 'received',
  };
  state.tickets.push(ticket);
  return ticket;
}

export function transferQueueEntry(state, id, input, clock, actorId) {
  const ticket = state.tickets.find(item => item.id === id && item.day === clock.day);
  requireCondition(ticket && ['booked', 'checked_in', 'skipped'].includes(ticket.status), 'Only a waiting or reserved entry can transfer.', 409);
  const serviceKey = input.service ?? ticket.service;
  const service = getService(state, serviceKey);
  requireCondition(canBookPhysical(service), 'Destination service is unavailable.', 409);
  const room = input.room ?? serviceRoom({ ...service, educationRouting: serviceKey === 'registrar' }, { ...ticket.visit, education: ticket.education });
  requireCondition(typeof room === 'string' && (room === service.location || service.routing?.some(rule => rule.room === room) ||
    serviceKey === 'registrar' && Object.values(rooms).includes(room)), 'Choose a room served by the selected service.');
  requireCondition(!state.tickets.some(other => other !== ticket && other.day === clock.day && other.service === serviceKey &&
    ['booked', 'checked_in', 'called', 'skipped'].includes(other.status) &&
    (ticket.accountId && ticket.accountId === other.accountId || ticket.visit?.studentId && ticket.visit.studentId === other.visit?.studentId)),
  'The visitor already has an active entry for the destination service.', 409);
  if (ticket.room === room && ticket.service === serviceKey) return ticket;
  const priorityOrder = ticket.priorityOrder ?? state.tickets.indexOf(ticket) + 1;
  const reservedService = ticket.reservedService ?? ticket.service;
  const roomChanged = room !== ticket.room;
  const reallocate = roomChanged || (serviceKey !== ticket.service && !ticket.numberScope);
  if (reallocate) {
    const nextNumber = allocateQueueNumber(state, serviceKey, service, room, clock.day);
    if (nextNumber.label !== ticket.label) replaceTicketQr(state, ticket);
    (ticket.numberHistory ??= []).push({ room: ticket.room, number: ticket.number, label: ticket.label, numberScope: ticket.numberScope,
      service: ticket.service, day: ticket.day, at: Date.now(), actorId });
    Object.assign(ticket, nextNumber);
  }
  if ((roomChanged || ticket.fileRequirement !== service.fileRequirement) && ticket.handoff) ticket.handoff = 'received';
  Object.assign(ticket, { service: serviceKey, room, serviceCode: service.code, fileRequirement: service.fileRequirement, priorityOrder, reservedService });
  return ticket;
}
