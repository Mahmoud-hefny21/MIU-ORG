import { roles } from './auth.js';
import { availability, bookingDays, rooms } from './queue.js';
import { serviceCatalog } from './service-catalog.js';
import { adminBookings, adminOverviewDetails, bookingJourney } from './admin-insights.js';
import { requireCondition } from './validation.js';
import { recordAdmissionsChange } from './admissions-membership.js';
import { createReservationReport, parseReportPeriod, reportScopeForRole } from './reservation-report.js';

export function mountAdmin(api, { queueClock, requireRole }) {
  api.get('/admin/controls', requireRole('admin'), async (req, res) => {
    res.json((await req.queueStore.read()).adminControls ?? {});
  });
  api.put('/admin/controls', requireRole('admin'), async (req, res) => {
    const { feature, paused, expected, confirm } = req.body;
    requireCondition(['onlineBookings', 'walkIns'].includes(feature) && typeof paused === 'boolean' &&
      typeof expected === 'boolean' && confirm === true, 'Confirm a valid booking control change.');
    res.json(await req.queueStore.change(state => {
      const controls = state.adminControls ??= {};
      requireCondition(Boolean(controls[feature]) === expected, 'This control changed. Reload and try again.', 409);
      if (paused !== expected) {
        controls[feature] = paused;
        recordAdmissionsChange(state, req.user, queueClock(), 'admin.booking_control', { feature, paused: expected }, { feature, paused });
      }
      return controls;
    }));
  });
  api.get('/admin/bookings', requireRole('admin'), async (req, res) => {
    const [state, accounts] = await Promise.all([req.queueStore.read(), req.accountAuth.accounts()]);
    res.json(adminBookings(state, accounts, req.query, serviceCatalog(state)));
  });
  api.get('/admin/bookings/:id', requireRole('admin'), async (req, res) => {
    res.json(bookingJourney(await req.queueStore.read(), req.params.id));
  });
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
    const [state, accounts] = await Promise.all([req.queueStore.read(), req.accountAuth.accounts()]);
    const scope = reportScopeForRole('admin', state);
    const file = await createReservationReport(state.tickets, day, accounts, { from, to, scope, catalog: serviceCatalog(state) });
    const rangeTag = from || to ? `${from || 'start'}-to-${to || day}` : day;
    res.attachment(`miu-past-reservations-${rangeTag}.xlsx`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(Buffer.from(file));
  });
  api.get('/admin/overview', requireRole('admin'), async (req, res) => {
    const now = queueClock();
    const start = performance.now();
    const database = req.queueStore.read().then(state => ({ state, readMs: Math.round(performance.now() - start) }));
    const [{ state, readMs }, accounts] = await Promise.all([database, req.accountAuth.accounts()]);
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
      ...adminOverviewDetails(state, req.user, now),
      health: { readMs, checkedAt: Date.now() },
      history: summarize(state.tickets),
      accounts: Object.fromEntries([...roles, 'disabled']
        .map(role => [role, accounts.filter(account => account.role === role).length])),
      days: bookingDays(now).map(day => {
        const tickets = state.tickets.filter(ticket => ticket.day === day.day);
        return { day: day.day, ...summarize(tickets), services: Object.entries(serviceCatalog(state)).map(([key, service]) => ({
          key, name: service.name, ...summarize(tickets.filter(ticket => ticket.service === key)),
          remaining: availability(state, key, day).reduce((total, slot) => total + slot.remaining, 0),
        })), rooms: Object.values(rooms).filter((room, index, all) => all.indexOf(room) === index)
          .map(room => ({ room, ...summarize(tickets.filter(ticket => ticket.service === 'registrar' && ticket.room === room)) })) };
      }),
    });
  });
}
