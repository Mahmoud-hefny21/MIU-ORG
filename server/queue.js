import { randomUUID } from 'node:crypto';
import { tokenToCodeHex } from './qr.js';
import { bookingDateRingCode, scheduleRingCode } from '../src/circle-schedule.js';
import { canBookPhysical, defaultSettings, getService, rooms, serviceOpenTo, services, serviceRoom, serviceRooms } from './service-catalog.js';
import { allocateQueueNumber } from './queue-numbering.js';
import { requireCondition } from './validation.js';
import { profileDetails, saveCustomerProfile } from './customer-profile.js';
import { sameMiuId } from '../src/miu-id.js';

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

function bookingsOnOtherDays(state, user, key, day, now) {
  return state.tickets.filter(ticket => ticket.accountId === user.id && ticket.service === key &&
    ticket.status === 'booked' && ticket.day !== day && !arrivalQrExpired(state, ticket, now));
}

export function dayBookingState(state, user, key, day, now = cairoNow()) {
  const existing = activeDayTickets(state, key, day).find(ticket => ticket.accountId === user.id);
  if (!existing) {
    const previous = bookingsOnOtherDays(state, user, key, day, now);
    return previous.length ? { status: 'change_day', previous: previous.map(({ id, day, label }) => ({ id, day, label })) } : { status: 'available' };
  }
  if (existing.status === 'booked') {
    return { status: 'active_exists', ticketId: existing.id, label: existing.label, room: existing.room, ticketStatus: existing.status };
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

export const arrivalHours = { start: '08:30', end: '15:00' };
const qrClosingMinute = 18 * 60;
// Visits close with the arrival hours; a placement test closes when it starts, whatever the hour.
const closingMinute = ticket => minutes(ticket.test ? ticket.start : arrivalHours.end);
const lateMessage = ticket => ticket.test ? 'This test has already started.' : 'Visiting hours have ended.';

export function arrivalQrExpired(state, ticket, clock) {
  if (ticket.day !== clock.day) return ticket.day < clock.day;
  if (ticket.test) return false;
  const closed = state.arrivalRoomClosures?.[ticket.service]?.[ticket.room];
  return clock.minute >= qrClosingMinute ||
    (closed?.day === clock.day && clock.minute >= closed.minute + 60);
}

export function arrivalRoomClosed(state, ticket, clock) {
  return !ticket.test && ticket.day === clock.day && clock.minute >= minutes(arrivalHours.end) &&
    activeStaffList(state, ticket.service, ticket.room, clock.day).length === 0;
}

function requireArrivalRoomOpen(state, ticket, clock) {
  requireCondition(!arrivalRoomClosed(state, ticket, clock),
    'Check-in is closed. No staff are on duty for this room.', 409);
}

export function dailyCapacity(state, key) {
  const settings = state.settings[key] ?? defaultSettings;
  return settings.dailyCapacity ?? Math.max(1, Math.floor((minutes(settings.end) - minutes(settings.start)) / 30)) * settings.capacity;
}

export function updateSettings(state, key, { capacity }, clock = cairoNow()) {
  requireCondition(getService(state, key) && Number.isInteger(capacity) && capacity >= 1 && capacity <= 5000,
    'Enter a daily capacity between 1 and 5000.');
  requireCondition(bookingDays(clock).every(({ day }) => activeDayTickets(state, key, day).length <= capacity),
    'Daily capacity cannot be lower than existing reservations.', 409);
  state.settings[key] = { ...arrivalHours, capacity, dailyCapacity: capacity };
  return state.settings[key];
}

export function remainingDayCapacity(state, key, { day, minute }) {
  if (!canBookPhysical(getService(state, key)) || minute >= minutes(arrivalHours.end)) return 0;
  return Math.max(0, dailyCapacity(state, key) - activeDayTickets(state, key, day).length);
}

export function activeStaffList(state, key, room = null, day) {
  const map = state.activeStaff?.[key];
  if (!map || typeof map !== 'object') return [];
  return Object.values(map).filter(member => (!day || !member.day || member.day === day) && (!room || !member.room || member.room === room));
}

export function setStaffDuty(state, key, user, active, timestamp = Date.now(), room = null, day, dutyClock = cairoNow(new Date(timestamp))) {
  const service = getService(state, key);
  requireCondition(service, 'Unknown service.', 404);
  const trackClosure = day === dutyClock.day && dutyClock.minute >= minutes(arrivalHours.end);
  const staffedRooms = trackClosure ? serviceRooms(key, service)
    .filter(name => activeStaffList(state, key, name, day).length) : [];
  if (!state.activeStaff || typeof state.activeStaff !== 'object') state.activeStaff = {};
  if (!state.activeStaff[key] || typeof state.activeStaff[key] !== 'object') state.activeStaff[key] = {};
  if (active) {
    state.activeStaff[key][user.id] = { id: user.id, name: user.display_name || user.name || 'Staff', since: timestamp, room, day };
  } else {
    delete state.activeStaff[key][user.id];
  }
  if (trackClosure) {
    state.arrivalRoomClosures ??= {};
    const closures = state.arrivalRoomClosures[key] ??= {};
    for (const name of serviceRooms(key, service)) {
      const closed = closures[name];
      if (closed?.day === day && dutyClock.minute >= closed.minute + 60) continue;
      if (activeStaffList(state, key, name, day).length) delete closures[name];
      else if (staffedRooms.includes(name)) closures[name] = dutyClock;
    }
  }
  return activeStaffList(state, key, null, day);
}

// Take a break / resume: the session stays, but a paused staff member receives no tickets and is not counted as working.
export function setStaffPause(state, key, user, paused, day) {
  const member = state.activeStaff?.[key]?.[user.id];
  requireCondition(member && (!member.day || member.day === day), 'Start serving before taking a break.', 409);
  requireCondition(!paused || !queueItems(state, key, day).some(ticket => ticket.status === 'called' && ticket.staffId === user.id),
    'Finish, hold or transfer the current student before taking a break.', 409);
  member.paused = paused;
  member.pausedAt = paused ? Date.now() : null;
  return member;
}

export function queueItems(state, key, day, room = null) {
  return dayTickets(state, key, day).filter(item => !room || item.room === room);
}

function comparePriority(a, b) {
  return (a.priorityOrder ?? a.number) - (b.priorityOrder ?? b.number);
}

// Staff in a room call only that room's tickets, so a ticket waits in its own room's queue.
export function queueStatus(state, key, day, ticket, room = ticket?.room ?? null, clock) {
  const tickets = queueItems(state, key, day, room);
  const current = tickets.filter(item => item.status === 'called');
  // Booked students count too: they are called by booking order, so an earlier booking that arrives later still goes first.
  const waiting = tickets.filter(item => item.status === 'checked_in' ||
    (item.status === 'booked' && (!clock || !arrivalQrExpired(state, item, clock))));
  const completed = tickets.filter(item => item.finishedAt && item.calledAt).sort((a, b) => a.finishedAt - b.finishedAt);
  const sample = completed.slice(-20);
  const average = sample.length ? sample.reduce((sum, item) => sum + (item.finishedAt - item.calledAt), 0) / sample.length / 60_000 : 5;
  const staffWorking = activeStaffList(state, key, room, day).filter(member => !member.paused).length;
  const active = !ticket || ['booked', 'checked_in'].includes(ticket.status);
  const ahead = active ? waiting.filter(item => !ticket || comparePriority(item, ticket) < 0).length + current.length : 0;
  return {
    peopleAhead: ahead,
    notArrived: active ? waiting.filter(item => item.status === 'booked' && (!ticket || comparePriority(item, ticket) < 0)).length : 0,
    waiting: waiting.filter(item => item.status === 'checked_in').length,
    estimatedMinutes: Math.ceil((ahead * average) / Math.max(1, staffWorking)),
    averageMinutes: Math.round(average * 10) / 10,
    nowServing: current.map(item => item.label).join(', ') || null,
    staffWorking,
  };
}

export function reserve(state, user, key, input, clock = cairoNow(), timestamp = Date.now()) {
  const service = getService(state, key);
  requireCondition(service?.role === user.role && serviceOpenTo(state, user, key), 'Service unavailable for this account.', 403);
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
  requireCondition(remainingDayCapacity(state, key, bookingDay), 'This day is no longer available. Select another day.', 409);

  const previous = booked.find(ticket => ticket.accountId === user.id && !inactiveTicket(ticket));
  requireCondition(previous?.status !== 'booked', 'You already have an active reservation for this service on this date.', 409);
  requireCondition(!previous || previous.status === 'completed', 'You are already checked in for this service on this date.', 409);
  requireCondition(!previous, 'You have already completed this service on this date.', 409);

  const replaced = bookingsOnOtherDays(state, user, key, input.day, clock);
  if (input.replaceIds !== undefined) {
    requireCondition(Array.isArray(input.replaceIds) && input.replaceIds.length === replaced.length &&
      replaced.every(ticket => input.replaceIds.includes(ticket.id)), 'Your previous reservation changed. Review your tickets and try again.', 409);
  }

  const details = profileDetails(state, user, input);
  requireCondition(input.purpose === undefined || typeof input.purpose === 'string' && input.purpose.trim().length <= 160,
    'Enter a shorter visit purpose.');
  requireCondition(input.note === undefined || typeof input.note === 'string' && input.note.trim().length <= 300,
    'Enter a shorter note.');
  const purpose = input.purpose?.trim();
  const note = input.note?.trim();
  const room = serviceRoom({ ...service, educationRouting: key === 'registrar' }, { ...input, faculty: details.faculty, major: details.major });
  const visit = {
    firstName: details.firstName, secondName: details.secondName,
    ...(details.studentId && { studentId: details.studentId }),
    ...(details.faculty && { faculty: details.faculty }),
    ...(details.major && { major: details.major }),
    ...(purpose && { purpose }),
  };
  const ticket = {
    id: randomUUID(), token: uniqueToken(state), requestId: input.requestId, accountId: user.id,
    createdAt: timestamp,
    name: [details.firstName, details.secondName].filter(Boolean).join(' ') || user.display_name, service: key, ...allocateQueueNumber(state, key, service, room, bookingDay.day),
    day: bookingDay.day, ...arrivalHours,
    room, serviceCode: service.code, fileRequirement: service.fileRequirement, visit, ...(note && { note }), priorityOrder: state.tickets.length + 1,
    education: key === 'registrar' ? input.education : null, status: 'booked', handoff: null,
  };
  for (const old of replaced) {
    old.status = 'replaced';
    old.replacedAt = timestamp;
    old.replacedBy = ticket.id;
  }
  if (replaced.length) ticket.replaces = replaced[0].id;
  state.tickets.push(ticket);
  saveCustomerProfile(state, user, details);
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
      requireCondition(!schedule || (bookingDateRingCode(code, byCircle.day) === schedule || scheduleRingCode(code, byCircle) === schedule),
        'This QR pass has an old reservation date. Open the updated ticket.', 409);
      return !day || byCircle.day === day ? byCircle : null;
    }
  }
  // 3. Manual booking label match (e.g., A001, R001, F001) — prefer today's active/latest ticket
  const labelMatches = pool.filter(item => item.label?.toLowerCase() === normalized);
  if (!labelMatches.length) return null;
  return labelMatches.find(item => !inactiveTicket(item)) || labelMatches.at(-1);
}

// Tests are booked, moved and cancelled in the admission portal, so this site never changes them itself.
export function requireLocalBooking(ticket) {
  requireCondition(!ticket.test, 'Change or cancel this test in the admission portal.', 409);
}

// A new day or room gives the booking a new number and QR; the old QR stops working.
export function renumberTicket(state, ticket, { day, room }) {
  const number = allocateQueueNumber(state, ticket.service, getService(state, ticket.service), room, day);
  replaceTicketQr(state, ticket);
  (ticket.numberHistory ??= []).push({ room: ticket.room, number: ticket.number, label: ticket.label,
    numberScope: ticket.numberScope, service: ticket.service, day: ticket.day });
  Object.assign(ticket, number, { day, room });
}

export function rescheduleReservation(state, ticket, input, now) {
  requireLocalBooking(ticket);
  requireCondition(ticket.status === 'booked' && ticket.day >= now.day, 'Only upcoming, unchecked-in reservations can be changed.', 409);
  requireCondition(ticket.day === input.originalDay && ticket.start === input.originalStart, 'This reservation changed. Look it up again.', 409);
  const day = bookingDays(now).find(item => item.day === input.day);
  requireCondition(day, 'Select today or one of the next two days.', 409);
  if (ticket.day === day.day) return ticket;
  requireCondition(remainingDayCapacity(state, ticket.service, day), 'This day is no longer available.', 409);
  requireCondition(!ticket.accountId || !activeDayTickets(state, ticket.service, day.day).some(item =>
    item.id !== ticket.id && item.accountId === ticket.accountId), 'This visitor already has a reservation for this service on that date.', 409);
  renumberTicket(state, ticket, { day: day.day, room: ticket.room });
  Object.assign(ticket, arrivalHours);
  return ticket;
}

export function lookupTicket(state, token, clock = cairoNow(), accounts = [], { arrival = false } = {}) {
  const ticket = findTicketByCode(state, token, clock.day) || findTicketByCode(state, token);
  requireCondition(ticket, 'No MIU Smart Queue booking matched this QR code.', 404);
  const account = accounts.find(item => item.id === ticket.accountId);
  const isToday = ticket.day === clock.day;
  if (arrival) {
    requireCondition(!arrivalQrExpired(state, ticket, clock), 'This arrival QR pass has expired.', 409);
    if (isToday && ticket.status === 'booked') requireArrivalRoomOpen(state, ticket, clock);
  }
  const isLate = isToday && clock.minute >= closingMinute(ticket);
  return {
    id: ticket.id,
    label: ticket.label,
    name: ticket.name,
    role: account?.role || services[ticket.service]?.role || null,
    contact: ticket.test ? null : account?.email || account?.username || null,
    test: ticket.test ?? null,
    service: ticket.service,
    serviceName: getService(state, ticket.service)?.name || ticket.service,
    day: ticket.day,
    start: ticket.start,
    end: ticket.end,
    room: ticket.room,
    education: ticket.education,
    visit: ticket.visit ?? null,
    note: ticket.note || null,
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
  requireCondition(!arrivalQrExpired(state, ticket, clock), 'This arrival QR pass has expired.', 409);
  requireArrivalRoomOpen(state, ticket, clock);
  const isLate = clock.minute >= closingMinute(ticket);
  if (isLate && !admitLate) {
    throw Object.assign(
      new Error(lateMessage(ticket) + ' Choose Admit late arrival to add them to the live queue.'),
      {
        status: 409,
        code: 'LATE_ARRIVAL',
        ticket: { label: ticket.label, name: ticket.name, room: ticket.room, start: ticket.start, end: ticket.end },
      },
    );
  }
  ticket.status = 'checked_in';
  ticket.checkedInAt = timestamp;
  if (note || !ticket.note) ticket.note = note;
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

const actionAliases = { hold: 'skip', resume: 'return' };

// Staff actions on one queue entry. Every change is checked against the ticket's current state, so a repeated
// or late request (double click, two staff) fails instead of repeating the change.
export function changeQueuePosition(state, key, id, rawAction, staffId, clock, room) {
  const action = actionAliases[rawAction] ?? rawAction;
  const tickets = queueItems(state, key, clock.day, room);
  const ticket = tickets.find(item => item.id === id);
  requireCondition(ticket, 'Queue entry unavailable.', 404);
  const ownCall = ticket.status === 'called' && (!ticket.staffId || ticket.staffId === staffId);
  const now = Date.now();
  if (action === 'start' || action === 'recall') {
    requireCondition(ownCall && (action === 'recall' || !ticket.startedAt), 'This student is not waiting to start with you.', 409);
    if (action === 'start') ticket.startedAt = now;
    else Object.assign(ticket, { recalledAt: now, callNoticeId: randomUUID() });
    return ticket;
  }
  if (action === 'call') {
    requireCondition(!currentStaffTicket(tickets, staffId), 'Complete or hold your current student first.', 409);
    const gate = getService(state, key)?.waitForFile;
    requireCondition(['checked_in', 'skipped'].includes(ticket.status) && (!gate || !ticket.fileRequirement || ticket.handoff === 'ready'),
      'This student cannot be called now.', 409);
  }
  const target = action === 'skip' && (ticket.status === 'checked_in' || ownCall) ? 'skipped' :
    action === 'return' && ticket.status === 'skipped' ? 'checked_in' :
      action === 'complete' && ownCall ? 'completed' :
        action === 'noshow' && ownCall ? 'no_show' :
          action === 'call' ? 'called' : null;
  requireCondition(target, 'This queue entry changed or is assigned to another staff member.', 409);
  const previous = { status: ticket.status, staffId: ticket.staffId, at: now, action };
  (ticket.queueHistory ??= []).push(previous);
  ticket.status = target;
  if (target === 'called') Object.assign(ticket, { calledAt: now, staffId, callNoticeId: randomUUID() });
  else if (target === 'completed') ticket.finishedAt = now;
  // Not finishedAt: wait estimates and service averages read finishedAt as a served student.
  else if (target === 'no_show') ticket.noShowAt = now;
  else {
    delete ticket.staffId;
    delete ticket.calledAt;
    delete ticket.startedAt;
  }
  return ticket;
}

// The serving staff member sends their current student to another service or room. The student keeps their
// place by check-in time; a different room gives a new number for that room.
export function transferCurrent(state, key, id, staffId, input, clock, room) {
  const ticket = queueItems(state, key, clock.day, room).find(item => item.id === id);
  requireCondition(ticket && ticket.status === 'called' && (!ticket.staffId || ticket.staffId === staffId),
    'Only your current student can be transferred.', 409);
  const previous = { status: ticket.status, staffId: ticket.staffId, at: Date.now(), action: 'transfer' };
  const { calledAt, startedAt } = ticket;
  Object.assign(ticket, { status: 'checked_in' });
  delete ticket.staffId;
  delete ticket.calledAt;
  delete ticket.startedAt;
  try {
    const moved = transferQueueEntry(state, id, input, clock, staffId);
    (moved.queueHistory ??= []).push(previous);
    return moved;
  } catch (error) {
    Object.assign(ticket, { status: previous.status, staffId: previous.staffId, calledAt, ...(startedAt && { startedAt }) });
    throw error;
  }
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
    (accountId && ticket.accountId === accountId || studentId && sameMiuId(ticket.visit?.studentId, studentId)) &&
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
  requireLocalBooking(ticket);
  const serviceKey = input.service ?? ticket.service;
  const service = getService(state, serviceKey);
  requireCondition(canBookPhysical(service), 'Destination service is unavailable.', 409);
  const room = input.room ?? serviceRoom({ ...service, educationRouting: serviceKey === 'registrar' }, { ...ticket.visit, education: ticket.education });
  requireCondition(typeof room === 'string' && (room === service.location || service.routing?.some(rule => rule.room === room) ||
    serviceKey === 'registrar' && Object.values(rooms).includes(room)), 'Choose a room served by the selected service.');
  requireCondition(!state.tickets.some(other => other !== ticket && other.day === clock.day && other.service === serviceKey &&
    ['booked', 'checked_in', 'called', 'skipped'].includes(other.status) &&
    (ticket.accountId && ticket.accountId === other.accountId || sameMiuId(ticket.visit?.studentId, other.visit?.studentId))),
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
