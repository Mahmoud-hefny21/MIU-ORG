import { randomUUID } from 'node:crypto';
import { tokenToCodeHex } from './qr.js';

export const services = {
  registrar: { name: 'Registrar', role: 'applicant', prefix: 'R', description: 'Complete your registration and submit your documents.', location: 'Registrar Office' },
  finance: { name: 'Tuition Payment', role: 'applicant', prefix: 'F', description: 'Reserve a visit to the Finance Office for tuition payment.', location: 'Finance Office' },
  advising: { name: 'Academic Advising', role: 'student', prefix: 'A', description: 'Attend your advising visit with your parent or guardian.', location: 'Academic Advising' },
};
export const rooms = { American: 'Room 007', British: 'Room 007', IG: 'Room 007', 'Egyptian Thanaweya Amma': 'Room OOB' };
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

export function requireCondition(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}

const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeLabel = value => [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, '0')).join(':');
const dayTickets = (state, service, day) => state.tickets.filter(ticket => ticket.service === service && ticket.day === day);
const activeDayTickets = (state, service, day) => dayTickets(state, service, day).filter(ticket => ticket.status !== 'replaced');

function uniqueToken(state) {
  const used = new Set(state.tickets.map(ticket => ticket.token).filter(Boolean));
  let token = randomUUID();
  while (used.has(token)) token = randomUUID();
  return token;
}

export function hasTurnPassed(state, ticket) {
  const tickets = dayTickets(state, ticket.service, ticket.day);
  const maxCalledNumber = tickets.reduce(
    (max, item) => (['called', 'completed'].includes(item.status) ? Math.max(max, item.number || 0) : max),
    0,
  );
  return maxCalledNumber > ticket.number;
}

export function canRebookMissed(state, ticket, now = cairoNow()) {
  if (!ticket || ticket.status !== 'booked') return false;
  const windowEnded = now.day === ticket.day && now.minute >= minutes(ticket.end);
  return windowEnded && hasTurnPassed(state, ticket);
}

export function dayBookingState(state, user, key, day, now = cairoNow()) {
  const existing = activeDayTickets(state, key, day).find(ticket => ticket.accountId === user.id);
  if (!existing) return { status: 'available' };
  if (existing.status === 'booked') {
    if (canRebookMissed(state, existing, now)) {
      return { status: 'rebook_missed', ticketId: existing.id, label: existing.label, start: existing.start, end: existing.end };
    }
    const windowEnded = now.day === existing.day && now.minute >= minutes(existing.end);
    return {
      status: 'active_exists',
      ticketId: existing.id,
      label: existing.label,
      reason: windowEnded
        ? 'Your queue turn has not passed yet. Check in for your original reservation or wait until your turn passes to rebook.'
        : 'You already have an active reservation for this service on this date. Rebooking is available only after your arrival window ends and your queue turn passes.',
    };
  }
  if (['checked_in', 'called'].includes(existing.status)) {
    return {
      status: 'active_exists',
      ticketId: existing.id,
      label: existing.label,
      reason: 'You are already checked in for this service on this date.',
    };
  }
  return {
    status: 'active_exists',
    ticketId: existing.id,
    label: existing.label,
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
  requireCondition(Object.hasOwn(services, key) && valid(start) && valid(end) && minutes(end) - minutes(start) >= 30 &&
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
  const { start, end, capacity } = state.settings[key];
  const booked = activeDayTickets(state, key, day);
  const slots = [];
  for (let startAt = minutes(start); startAt + 30 <= minutes(end); startAt += 30) {
    const startTime = timeLabel(startAt);
    const remaining = Math.max(0, capacity - booked.filter(ticket => ticket.start === startTime).length);
    slots.push({ start: startTime, end: timeLabel(startAt + 30), remaining: startAt >= minute ? remaining : 0 });
  }
  return slots;
}

export function activeStaffList(state, key) {
  const map = state.activeStaff?.[key];
  if (!map || typeof map !== 'object') return [];
  return Object.values(map);
}

export function setStaffDuty(state, key, user, active, timestamp = Date.now()) {
  requireCondition(Object.hasOwn(services, key), 'Unknown service.', 404);
  if (!state.activeStaff || typeof state.activeStaff !== 'object') state.activeStaff = {};
  if (!state.activeStaff[key] || typeof state.activeStaff[key] !== 'object') state.activeStaff[key] = {};
  if (active) {
    state.activeStaff[key][user.id] = { id: user.id, name: user.display_name || user.name || 'Staff', since: timestamp };
  } else {
    delete state.activeStaff[key][user.id];
  }
  return activeStaffList(state, key);
}

export function queueStatus(state, key, day, ticket) {
  const tickets = dayTickets(state, key, day);
  const current = tickets.find(item => item.status === 'called');
  const waiting = tickets.filter(item => item.status === 'checked_in');
  const completed = tickets.filter(item => item.finishedAt && item.calledAt);
  const sample = completed.slice(-20);
  const average = sample.length ? sample.reduce((sum, item) => sum + (item.finishedAt - item.calledAt), 0) / sample.length / 60_000 : 5;
  const staffWorking = activeStaffList(state, key).length;
  const active = !ticket || ['booked', 'checked_in'].includes(ticket.status);
  const ahead = active ? waiting.filter(item => !ticket || item.number < ticket.number).length + Number(Boolean(current)) : 0;
  return {
    peopleAhead: ahead,
    estimatedMinutes: Math.ceil((ahead * average) / Math.max(1, staffWorking)),
    nowServing: current?.label || null,
    staffWorking,
  };
}

export function reserve(state, user, key, input, clock = cairoNow(), timestamp = Date.now()) {
  requireCondition(Object.hasOwn(services, key) && services[key].role === user.role, 'Service unavailable for this account.', 403);
  requireCondition(typeof input.requestId === 'string' && /^[a-f0-9-]{36}$/i.test(input.requestId), 'Invalid reservation request.');
  const booked = dayTickets(state, key, input.day);
  const existing = booked.find(ticket => ticket.accountId === user.id && ticket.requestId === input.requestId);
  if (existing) return existing;
  const bookingDay = bookingDays(clock).find(({ day }) => day === input.day);
  requireCondition(bookingDay, 'You can book for today or up to 2 days ahead.', 409);
  requireCondition(key !== 'registrar' || (typeof input.education === 'string' && Object.hasOwn(rooms, input.education)),
    'Select your educational system.');
  const slot = availability(state, key, bookingDay).find(item => item.start === input.start);
  requireCondition(slot?.remaining, 'This window is no longer available. Select another time.', 409);

  const previous = booked.find(ticket => ticket.accountId === user.id && ticket.status !== 'replaced');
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
    } else if (['checked_in', 'called'].includes(previous.status)) {
      requireCondition(false, 'You are already checked in for this service on this date.', 409);
    } else {
      requireCondition(false, 'You have already completed this service on this date.', 409);
    }
  }

  const number = booked.reduce((max, ticket) => Math.max(max, ticket.number), 0) + 1;
  const ticket = {
    id: randomUUID(), token: uniqueToken(state), requestId: input.requestId, accountId: user.id,
    name: user.display_name, service: key, number, label: services[key].prefix + String(number).padStart(3, '0'),
    day: bookingDay.day, start: slot.start, end: slot.end,
    room: key === 'registrar' ? rooms[input.education] : services[key].location,
    education: key === 'registrar' ? input.education : null, status: 'booked', handoff: null,
  };
  if (previous) {
    previous.status = 'replaced';
    previous.replacedAt = timestamp;
    previous.replacedBy = ticket.id;
    ticket.replaces = previous.id;
  }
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
  if (/^[a-f0-9]{12}$/.test(normalized)) {
    const byCircle = pool.find(item => item.token && tokenToCodeHex(item.token) === normalized);
    if (byCircle) return byCircle;
  }
  // 3. Manual booking label match (e.g., A001, R001, F001) — prefer today's active/latest ticket
  const labelMatches = pool.filter(item => item.label?.toLowerCase() === normalized);
  if (!labelMatches.length) return null;
  return labelMatches.find(item => item.status !== 'replaced') || labelMatches.at(-1);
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
    serviceName: services[ticket.service]?.name || ticket.service,
    day: ticket.day,
    start: ticket.start,
    end: ticket.end,
    room: ticket.room,
    education: ticket.education,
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
  if (ticket.service === 'registrar') ticket.handoff = 'received';
  return ticket;
}

export function callNext(state, key, expectedId, clock = cairoNow(), timestamp = Date.now()) {
  const tickets = dayTickets(state, key, clock.day);
  const current = tickets.find(ticket => ticket.status === 'called');
  requireCondition((current?.id || null) === expectedId, 'Queue changed. Refresh before calling the next ticket.', 409);
  const next = tickets.filter(ticket => ticket.status === 'checked_in').sort((a, b) => a.number - b.number)[0];
  requireCondition(current || next, 'There are no checked-in tickets.', 409);
  if (current) Object.assign(current, { status: 'completed', finishedAt: timestamp });
  if (next) Object.assign(next, { status: 'called', calledAt: timestamp });
  return next || null;
}
