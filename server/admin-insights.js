import { admissionsDashboard } from './admissions-dashboard.js';
import { requireCondition } from './validation.js';

export function adminOverviewDetails(state, user, clock, now = Date.now()) {
  const { rooms, teams } = admissionsDashboard(state, user, clock);
  const days = new Map(Array.from({ length: 7 }, (_, index) => [
    new Date(Date.parse(clock.day) - (6 - index) * 86400000).toISOString().slice(0, 10), { bookings: 0, visitors: 0 },
  ]));
  const today = state.tickets.filter(ticket => ticket.day === clock.day && ticket.status !== 'replaced');
  for (const ticket of state.tickets) {
    const day = days.get(ticket.day);
    if (!day || ticket.status === 'replaced') continue;
    if (!ticket.walkInBy) day.bookings++;
    if (ticket.checkedInAt) day.visitors++;
  }
  const files = (state.admissions?.fileRequests ?? []).filter(item => ['pending', 'searching', 'found'].includes(item.status));
  const delayed = files.filter(item => Number.isFinite(item.requestedAt) && now - item.requestedAt >= 20 * 60000);
  const alerts = [];
  if (delayed.length) alerts.push({ id: 'files', heading: 'Delayed file requests', detail: delayed.length + ' open for at least 20 minutes', href: '/staff/handoff' });
  for (const team of teams) {
    if (team.expected && !state.admissions?.schedules?.some(item => item.day === clock.day && item.teamId === team.teamId &&
      item.seasonId === team.seasonId && item.published)) {
      alerts.push({ id: team.teamId + ':' + team.seasonId, heading: 'Assignments not published', detail: team.team, href: '/admissions' });
    }
  }
  const average = (start, end) => {
    const samples = today.filter(item => Number.isFinite(item[start]) && Number.isFinite(item[end]) && item[end] >= item[start]);
    return samples.length ? Math.round(samples.reduce((sum, item) => sum + item[end] - item[start], 0) / samples.length / 60000) : null;
  };
  return {
    rooms, teams, alerts, activity: [...days].map(([day, counts]) => ({ day, ...counts })),
    today: { walkIns: today.filter(item => item.walkInBy).length, checkedIn: today.filter(item => item.checkedInAt).length,
      pendingFiles: files.length, averageWait: average('checkedInAt', 'calledAt'), averageService: average('calledAt', 'finishedAt') },
  };
}

export function adminBookings(state, accounts, query, catalog) {
  const q = typeof query.q === 'string' ? query.q.trim().toLowerCase().slice(0, 120) : '';
  const page = query.page === undefined ? 1 : Number(query.page);
  requireCondition(Number.isSafeInteger(page) && page >= 1 && page <= 100000, 'Choose a valid page.');
  const byId = new Map(accounts.map(account => [account.id, account]));
  const rows = state.tickets.filter(ticket => {
    if ((query.day && ticket.day !== query.day) || (query.service && ticket.service !== query.service) ||
      (query.room && ticket.room !== query.room) || (query.status && ticket.status !== query.status) ||
      (query.type && query.type !== (ticket.walkInBy ? 'walk-in' : 'online'))) return false;
    return !q || [ticket.name, ticket.id, ticket.label, ticket.visit?.studentId, byId.get(ticket.accountId)?.email]
      .some(value => typeof value === 'string' && value.toLowerCase().includes(q));
  }).sort((a, b) => b.day.localeCompare(a.day) || b.number - a.number || a.id.localeCompare(b.id));
  return { total: rows.length, page, items: rows.slice((page - 1) * 25, page * 25).map(ticket => ({
    id: ticket.id, label: ticket.label, name: ticket.name, day: ticket.day, room: ticket.room, status: ticket.status,
    service: catalog[ticket.service]?.name ?? ticket.service, type: ticket.walkInBy ? 'Walk-in' : 'Online',
  })) };
}

export function bookingJourney(state, id) {
  const ticket = state.tickets.find(item => item.id === id);
  requireCondition(ticket, 'Booking not found.', 404);
  const events = [];
  function add(at, label, actorId, detail) {
    if (Number.isFinite(at)) events.push({ at, label, actorId, detail });
  }
  add(ticket.createdAt, 'Booking created', ticket.accountId);
  add(ticket.checkedInAt, 'Checked in', ticket.checkedInBy ?? ticket.walkInBy);
  add(ticket.calledAt, 'Called', ticket.staffId);
  add(ticket.finishedAt, 'Completed', ticket.staffId);
  add(ticket.noShowAt, 'No show', ticket.staffId);
  add(ticket.replacedAt, 'Reservation replaced');
  add(ticket.cancelledAt, 'Reservation cancelled');
  for (const entry of ticket.numberHistory ?? []) add(entry.at, 'Room transfer', entry.actorId, entry.room + ' · ' + entry.label);
  for (const file of state.admissions?.fileRequests ?? []) if (file.ticketId === id) {
    add(file.requestedAt, 'File requested', file.requesterId);
    if (file.status === 'delivered') add(file.updatedAt, 'File delivered', file.claimantId);
  }
  return { events: events.sort((a, b) => a.at - b.at) };
}
