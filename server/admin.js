import { roles } from './auth.js';
import { availability, bookingDays, rooms, services } from './queue.js';

export function mountAdmin(api, { auth, store, queueClock, requireRole }) {
  api.get('/admin/accounts', requireRole('admin'), async (req, res) => res.json(await auth.accounts()));
  api.post('/admin/accounts', requireRole('admin'), async (req, res) => res.status(201).json(await auth.createAccount(req.body)));
  api.put('/admin/accounts/:id/role', requireRole('admin'), async (req, res) => {
    await auth.setUniversityRole(req.params.id, req.body.role);
    res.json({ ok: true });
  });
  api.put('/admin/accounts/:id/password', requireRole('admin'), async (req, res) => {
    await auth.resetApplicantPassword(req.params.id, req.body.password);
    res.json({ ok: true });
  });
  api.get('/admin/overview', requireRole('admin'), async (req, res) => {
    const now = queueClock();
    const state = await store.read();
    const accounts = await auth.accounts();
    const summarize = tickets => ({
      total: tickets.length,
      booked: tickets.filter(ticket => ticket.status === 'booked').length,
      waiting: tickets.filter(ticket => ticket.status === 'checked_in').length,
      called: tickets.filter(ticket => ticket.status === 'called').length,
      completed: tickets.filter(ticket => ticket.status === 'completed').length,
    });
    res.json({
      history: summarize(state.tickets),
      accounts: Object.fromEntries([...roles, 'disabled']
        .map(role => [role, accounts.filter(account => account.role === role).length])),
      days: bookingDays(now).map(day => {
        const tickets = state.tickets.filter(ticket => ticket.day === day.day);
        return { day: day.day, ...summarize(tickets), services: Object.entries(services).map(([key, service]) => ({
          key, name: service.name, ...summarize(tickets.filter(ticket => ticket.service === key)),
          remaining: availability(state, key, day).reduce((total, slot) => total + slot.remaining, 0),
        })), rooms: Object.values(rooms).filter((room, index, all) => all.indexOf(room) === index)
          .map(room => ({ room, ...summarize(tickets.filter(ticket => ticket.service === 'registrar' && ticket.room === room)) })) };
      }),
    });
  });
}
