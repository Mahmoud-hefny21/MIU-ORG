import { randomUUID } from 'node:crypto';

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
    tickets: [],
  };
}

export function requireCondition(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}

const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeLabel = value => [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, '0')).join(':');
const dayTickets = (state, service, day) => state.tickets.filter(ticket => ticket.service === service && ticket.day === day);

export function bookingDays(clock) {
  const next = new Date(clock.day + 'T00:00:00Z');
  next.setUTCDate(next.getUTCDate() + 1);
  return [clock, { day: next.toISOString().slice(0, 10), minute: 0 }];
}

export function updateSettings(state, key, { start, end, capacity }, clock = cairoNow()) {
  const valid = value => typeof value === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);
  requireCondition(Object.hasOwn(services, key) && valid(start) && valid(end) && minutes(end) - minutes(start) >= 30 &&
    Number.isInteger(capacity) && capacity >= 1 && capacity <= 100, 'Enter valid hours and capacity (1–100).');
  const existing = bookingDays(clock).flatMap(({ day }) => dayTickets(state, key, day));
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
  const booked = dayTickets(state, key, day);
  const slots = [];
  for (let startAt = minutes(start); startAt + 30 <= minutes(end); startAt += 30) {
    const startTime = timeLabel(startAt);
    const remaining = Math.max(0, capacity - booked.filter(ticket => ticket.start === startTime).length);
    slots.push({ start: startTime, end: timeLabel(startAt + 30), remaining: startAt >= minute ? remaining : 0 });
  }
  return slots;
}

export function queueStatus(state, key, day, ticket) {
  const tickets = dayTickets(state, key, day);
  const current = tickets.find(item => item.status === 'called');
  const waiting = tickets.filter(item => item.status === 'checked_in');
  const completed = tickets.filter(item => item.finishedAt && item.calledAt);
  const sample = completed.slice(-20);
  const average = sample.length ? sample.reduce((sum, item) => sum + (item.finishedAt - item.calledAt), 0) / sample.length / 60_000 : 5;
  const active = !ticket || ['booked', 'checked_in'].includes(ticket.status);
  const ahead = active ? waiting.filter(item => !ticket || item.number < ticket.number).length + Number(Boolean(current)) : 0;
  return { peopleAhead: ahead, estimatedMinutes: Math.ceil(ahead * average), nowServing: current?.label || null };
}

export function reserve(state, user, key, input, clock = cairoNow()) {
  requireCondition(Object.hasOwn(services, key) && services[key].role === user.role, 'Service unavailable for this account.', 403);
  const booked = dayTickets(state, key, input.day);
  const existing = booked.find(ticket => ticket.accountId === user.id && ticket.requestId === input.requestId);
  if (existing) return existing;
  requireCondition(typeof input.requestId === 'string' && /^[a-f0-9-]{36}$/i.test(input.requestId), 'Invalid reservation request.');
  const bookingDay = bookingDays(clock).find(({ day }) => day === input.day);
  requireCondition(bookingDay, 'You can book for today or tomorrow.', 409);
  requireCondition(key !== 'registrar' || Object.hasOwn(rooms, input.education), 'Select your educational system.');
  const slot = availability(state, key, bookingDay).find(item => item.start === input.start);
  requireCondition(slot?.remaining, 'This window is no longer available. Select another time.', 409);
  const number = booked.reduce((max, ticket) => Math.max(max, ticket.number), 0) + 1;
  const ticket = {
    id: randomUUID(), token: randomUUID(), requestId: input.requestId, accountId: user.id,
    name: user.display_name, service: key, number, label: services[key].prefix + String(number).padStart(3, '0'),
    day: bookingDay.day, start: slot.start, end: slot.end,
    room: key === 'registrar' ? rooms[input.education] : services[key].location,
    education: key === 'registrar' ? input.education : null, status: 'booked', handoff: null,
  };
  state.tickets.push(ticket);
  return ticket;
}

export function checkIn(state, token, note, clock = cairoNow()) {
  const ticket = state.tickets.find(item => item.token === token && item.day === clock.day);
  requireCondition(ticket, 'No ticket for today matched this code.', 404);
  requireCondition(ticket.status === 'booked', 'This ticket has already been checked in.', 409);
  ticket.status = 'checked_in';
  ticket.note = note;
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
