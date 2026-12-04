import { roles } from './auth.js';
import { availability, bookingDays, rooms, services } from './queue.js';
import { createReservationReport, parseReportPeriod, reportScopeForRole } from './reservation-report.js';

export function mountAdmin(api, { queueClock, requireRole }) {
  api.get('/admin/accounts', requireRole('admin'), async (req, res) => res.json(await req.accountAuth.accounts()));
  api.post('/admin/accounts', requireRole('admin'), async (req, res) => res.status(201).json(await req.accountAuth.createAccount(req.body)));
  api.put('/admin/accounts/:id/role', requireRole('admin'), async (req, res) => {
    await req.accountAuth.setUniversityRole(req.params.id, req.body.role);
    res.json({ ok: true });
  });
  api.put('/admin/accounts/:id/password', requireRole('admin'), async (req, res) => {
    await req.accountAuth.resetApplicantPassword(req.params.id, req.body.password);
    res.json({ ok: true });
  });
  api.get('/admin/reservations.xlsx', requireRole('admin'), async (req, res) => {
    const { day } = queueClock();
    const { from, to } = parseReportPeriod(req.query);
    const scope = reportScopeForRole('admin');
    const [{ tickets }, accounts] = await Promise.all([req.queueStore.read(), req.accountAuth.accounts()]);
    const file = await createReservationReport(tickets, day, Boolean(req.user.testRole), accounts, { from, to, scope });
    const prefix = req.user.testRole ? 'miu-test' : 'miu';
    const rangeTag = from || to ? `${from || 'start'}-to-${to || day}` : day;
    res.attachment(`${prefix}-past-reservations-${rangeTag}.xlsx`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(Buffer.from(file));
  });
  api.get('/admin/overview', requireRole('admin'), async (req, res) => {
    const now = queueClock();
    const [state, accounts] = await Promise.all([req.queueStore.read(), req.accountAuth.accounts()]);
    const summarize = tickets => {
      const active = tickets.filter(ticket => ticket.status !== 'replaced');
      return {
        total: active.length,
        booked: active.filter(ticket => ticket.status === 'booked').length,
        waiting: active.filter(ticket => ticket.status === 'checked_in').length,
        called: active.filter(ticket => ticket.status === 'called').length,
        completed: active.filter(ticket => ticket.status === 'completed').length,
      };
    };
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
