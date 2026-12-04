import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { fileURLToPath } from 'node:url';
import { createStore, databaseSettings } from './store.js';
import { createAuth, publicUser } from './auth.js';
import { mountAdmin } from './admin.js';
import { createPush } from './push.js';
import { clientConfig, pushSettings } from './client-config.js';
import { renderTicketQr } from './qr.js';
import { createReservationReport, parseReportPeriod, reportScopeForRole } from './reservation-report.js';
import { activeStaffList, availability, bookingDays, cairoNow, callNext, checkIn, dayBookingState, initialState, lookupTicket, queueStatus, requireCondition, reserve, rooms, services, setStaffDuty, updateSettings } from './queue.js';

export async function createApp(env = process.env, { store: injectedStore, accounts, clock: queueClock = cairoNow } = {}) {
  const store = injectedStore || await createStore(env.APP_MODE || 'local', databaseSettings(env));
  const localTestEmail = env.NODE_ENV !== 'production' && !env.VERCEL && !env.API_PROXY_SECRET && !env.API_UPSTREAM_URL
    ? env.LOCAL_TEST_ADMIN_EMAIL?.trim().toLowerCase() : undefined;
  const auth = createAuth({ pool: store.pool, accounts, localTestEmail, googleClientId: env.GOOGLE_CLIENT_ID, secure: env.COOKIE_SECURE === 'true' });
  let testState = initialState();
  const testStore = {
    read: async () => structuredClone(testState),
    change: async mutate => {
      const nextState = structuredClone(testState);
      const result = mutate(nextState);
      testState = nextState;
      return result;
    },
  };
  const testAuth = createAuth({ accounts: [
    { id: 'local-test-admin', email: localTestEmail, display_name: 'Local test administrator', role: 'admin' },
  ] });
  const push = createPush(pushSettings(env));
  const app = express();
  const api = express.Router();
  const usherRooms = { inside_007: 'Room 007', inside_oob: 'Room OOB' };
  const handoffRoles = [...Object.keys(usherRooms), 'registrar', 'admin'];
  const canSeeRoom = (role, room) => !usherRooms[role] || usherRooms[role] === room;
  const staffQueues = { registrar: 'registrar', advising_staff: 'advising', finance_staff: 'finance' };
  const canCallQueue = (role, service) => staffQueues[role] === service;
  const origins = (env.APP_ORIGINS || ('http://localhost:5173,http://localhost:' + (env.PORT || 3001))).split(',').map(value => value.trim());
  if (env.VERCEL_URL) origins.push('https://' + env.VERCEL_URL);
  if (env.VERCEL_PROJECT_PRODUCTION_URL) origins.push('https://' + env.VERCEL_PROJECT_PRODUCTION_URL);
  app.disable('x-powered-by');
  if (env.VERCEL === '1') app.set('trust proxy', 1);
  app.use((req, res, next) => {
    const referrerPolicy = req.hostname === 'localhost' ? 'no-referrer-when-downgrade' : 'strict-origin-when-cross-origin';
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': referrerPolicy, 'X-Frame-Options': 'DENY' });
    next();
  });
  app.use('/api', api);
  const proxyKey = env.API_PROXY_SECRET ? Buffer.from(env.API_PROXY_SECRET) : null;
  if (proxyKey) api.use((req, res, next) => {
    const candidate = Buffer.from(req.get('x-queue-proxy-key') || '');
    requireCondition(candidate.length === proxyKey.length && timingSafeEqual(candidate, proxyKey), 'Access denied.', 403);
    next();
  });
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(express.json({ limit: '16kb' }));
  api.use((req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) {
      requireCondition(origins.includes(req.get('origin')) && req.is('application/json'), 'Invalid request origin or content type.', 403);
      requireCondition(req.body && typeof req.body === 'object' && !Array.isArray(req.body), 'Provide a JSON object.');
    }
    next();
  });
  const signInLimit = rateLimit({ windowMs: 15 * 60_000, limit: 30, message: { error: 'Too many sign-in attempts. Try again later.' },
    ...(proxyKey && { keyGenerator: req => {
      const ip = req.get('x-queue-client-ip');
      return ipKeyGenerator(isIP(ip) ? ip : req.ip);
    } }),
  });
  api.get('/config', (req, res) => res.json(clientConfig(env)));
  api.get('/session', async (req, res) => {
    const user = await auth.read(req);
    res.json({ user: user ? publicUser(user) : null });
  });
  api.post('/session/password', signInLimit, async (req, res) => {
    res.json({ user: await auth.session(req, res, await auth.password(req.body.username, req.body.password)) });
  });
  api.post('/session/google', signInLimit, async (req, res) => {
    res.json({ user: await auth.session(req, res, await auth.google(req.body.credential)) });
  });
  api.post('/session/logout', async (req, res) => {
    await auth.logout(req, res);
    res.json({ ok: true });
  });
  if (localTestEmail) {
    api.post('/session/test-role', async (req, res) => {
      requireCondition(
        req.get('origin') === 'http://localhost:5173' || req.get('origin') === 'http://localhost:' + (env.PORT || 3001),
        'Role testing is available on localhost.', 403,
      );
      res.json({ user: await auth.switchTestRole(req, req.body.role) });
    });
  }

  api.use(async (req, res, next) => {
    req.user = await auth.read(req);
    requireCondition(req.user, 'Sign in to continue.', 401);
    req.queueStore = req.user.testRole ? testStore : store;
    req.accountAuth = req.user.testRole ? testAuth : auth;
    next();
  });
  const requireRole = (...roles) => (req, res, next) => {
    requireCondition(roles.includes(req.user.role), 'You do not have access to this action.', 403);
    next();
  };
  mountAdmin(api, { queueClock, requireRole });
  const serviceKey = req => {
    const key = req.params.service;
    requireCondition(Object.hasOwn(services, key), 'Unknown service.', 404);
    return key;
  };
  const serializeTicket = (state, ticket) => {
    const { token, id, service, label, day, start, end, room, status, checkedInAt, admittedLate, replacedAt } = ticket;
    return {
      token, id, service, label, day, start, end, room, status,
      ...(checkedInAt && { checkedInAt }),
      ...(admittedLate && { admittedLate }),
      ...(replacedAt && { replacedAt }),
      ...queueStatus(state, service, day, ticket),
    };
  };
  api.get('/services', (req, res) => res.json(Object.entries(services)
    .filter(([, service]) => service.role === req.user.role).map(([id, service]) => ({ id, ...service }))));
  api.get('/services/:service', async (req, res) => {
    const key = serviceKey(req);
    requireCondition(services[key].role === req.user.role, 'Service unavailable for this account.', 403);
    const now = queueClock();
    const state = await req.queueStore.read();
    res.json({ day: now.day, settings: state.settings[key], slots: availability(state, key, now),
      bookingDays: bookingDays(now).map(day => ({
        day: day.day,
        slots: availability(state, key, day),
        bookingState: dayBookingState(state, req.user, key, day.day, now),
      })),
      rooms: key === 'registrar' ? rooms : null, ...queueStatus(state, key, now.day) });
  });
  api.post('/services/:service/reservations', async (req, res) => {
    const ticket = await req.queueStore.change(state => reserve(state, req.user, serviceKey(req), req.body, queueClock()));
    res.status(201).json({ id: ticket.id });
  });
  api.get('/tickets', async (req, res) => {
    const state = await req.queueStore.read();
    res.json(state.tickets.filter(item => item.accountId === req.user.id).reverse().map(ticket => serializeTicket(state, ticket)));
  });
  api.get('/tickets/:id/qr', async (req, res) => {
    const state = await req.queueStore.read();
    const ticket = state.tickets.find(item => item.id === req.params.id && item.accountId === req.user.id);
    requireCondition(ticket, 'Ticket not found.', 404);
    res.type('png').send(await renderTicketQr(ticket.token));
  });
  api.get('/push', (req, res) => res.json({ alias: req.user.testRole ? null : push.alias(req.user.id) }));
  api.post('/operations/lookup', requireRole('outside', 'admin'), async (req, res) => {
    const { code } = req.body;
    requireCondition(typeof code === 'string' && code.trim().length > 0, 'Enter or scan a valid QR code.');
    const [state, accounts] = await Promise.all([req.queueStore.read(), req.accountAuth.accounts()]);
    res.json(lookupTicket(state, code.trim().toLowerCase(), queueClock(), accounts));
  });
  api.post('/operations/check-in', requireRole('outside', 'admin'), async (req, res) => {
    const { code, note = '', admitLate = false } = req.body;
    requireCondition(typeof code === 'string' && typeof note === 'string' && note.length <= 300, 'Enter a valid ticket code and note.');
    const ticket = await req.queueStore.change(state => checkIn(state, code.trim().toLowerCase(), note.trim(), queueClock(), { admitLate: Boolean(admitLate) }));
    res.json({ label: ticket.label, name: ticket.name, room: ticket.room, checkedInAt: ticket.checkedInAt, admittedLate: Boolean(ticket.admittedLate) });
  });
  api.get('/operations/reservations.xlsx', requireRole('admin', ...Object.keys(staffQueues)), async (req, res) => {
    const scope = reportScopeForRole(req.user.role);
    requireCondition(scope, 'Report unavailable for this role.', 403);
    const { day } = queueClock();
    const { from, to } = parseReportPeriod(req.query);
    const [{ tickets }, accounts] = await Promise.all([req.queueStore.read(), req.accountAuth.accounts()]);
    const file = await createReservationReport(tickets, day, Boolean(req.user.testRole), accounts, { from, to, scope });
    const prefix = req.user.testRole ? 'miu-test' : 'miu';
    const rangeTag = from || to ? `${from || 'start'}-to-${to || day}` : day;
    res.attachment(`${prefix}-${scope.id}-reservations-${rangeTag}.xlsx`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(Buffer.from(file));
  });
  api.get('/operations', requireRole('outside', ...handoffRoles, 'advising_staff', 'finance_staff'), async (req, res) => {
    const state = await req.queueStore.read();
    const { day } = queueClock();
    const tickets = state.tickets.filter(ticket => ticket.day === day);
    const handoffs = handoffRoles.includes(req.user.role)
      ? tickets.filter(ticket => ticket.handoff && canSeeRoom(req.user.role, ticket.room)).map(({ id, label, name, room, education, note, handoff }) =>
        ({ id, label, name, room, education, note, handoff })) : [];
    const queues = Object.keys(services).filter(key => req.user.role === 'admin' || canCallQueue(req.user.role, key)).map(key => {
      const items = tickets.filter(ticket => ticket.service === key);
      const staff = activeStaffList(state, key);
      return { key, name: services[key].name, settings: state.settings[key], ...queueStatus(state, key, day),
        onDuty: staff.some(member => member.id === req.user.id),
        currentId: items.find(ticket => ticket.status === 'called')?.id || null,
        booked: items.length, completed: items.filter(ticket => ticket.status === 'completed').length };
    });
    res.json({ day, handoffs, queues });
  });
  api.post('/operations/handoff/:id', requireRole(...Object.keys(usherRooms), 'admin'), async (req, res) => {
    await req.queueStore.change(state => {
      const ticket = state.tickets.find(item => item.id === req.params.id && item.day === queueClock().day && item.handoff);
      requireCondition(ticket && canSeeRoom(req.user.role, ticket.room), 'Handoff unavailable.', 404);
      const progression = { received: 'preparing', preparing: 'ready' };
      requireCondition(Boolean(progression[ticket.handoff]) && progression[ticket.handoff] === req.body.status, 'Handoff has already changed.', 409);
      ticket.handoff = req.body.status;
    });
    res.json({ ok: true });
  });
  api.post('/operations/queues/:service/duty', requireRole(...Object.keys(staffQueues)), async (req, res) => {
    const key = serviceKey(req);
    requireCondition(canCallQueue(req.user.role, key), 'You do not have access to this service queue.', 403);
    requireCondition(typeof req.body.active === 'boolean', 'Specify whether you are on duty.');
    const staff = await req.queueStore.change(state => setStaffDuty(state, key, req.user, req.body.active));
    res.json({ onDuty: req.body.active, staffWorking: staff.length });
  });
  api.post('/operations/queues/:service/next', requireRole(...Object.keys(staffQueues)), async (req, res) => {
    const key = serviceKey(req);
    requireCondition(canCallQueue(req.user.role, key), 'You do not have access to this service queue.', 403);
    const ticket = await req.queueStore.change(state => {
      setStaffDuty(state, key, req.user, true);
      return callNext(state, key, req.body.currentId, queueClock());
    });
    if (!req.user.testRole) await push.queueCalled(ticket).catch(error => console.error('OneSignal:', error.message));
    res.json({ nowServing: ticket?.label || null });
  });
  api.put('/operations/queues/:service/settings', requireRole('admin'), async (req, res) => {
    res.json(await req.queueStore.change(state => updateSettings(state, serviceKey(req), req.body, queueClock())));
  });
  api.use((req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  const clientDirectory = fileURLToPath(new URL('../dist/', import.meta.url));
  app.use(express.static(clientDirectory));
  app.get(['/home', '/help', '/profile', '/sign-in{/:panel}', '/services{/:service}{/book}', '/tickets{/:id}', '/staff{/:view}'], (req, res) => {
    res.sendFile('index.html', { root: clientDirectory });
  });
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status || 500;
    if (status === 500) console.error(error);
    let message = error.message;
    if (error.type === 'entity.parse.failed') message = 'Send a valid JSON request.';
    if (status === 500) message = 'An unexpected error occurred.';
    res.status(status).json({
      error: message,
      ...(status < 500 && error.code && { code: error.code }),
      ...(status < 500 && error.ticket && { ticket: error.ticket }),
    });
  });
  return app;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const app = await createApp();
  const port = Number(process.env.PORT || 3001);
  app.listen(port, process.env.BIND_HOST || '127.0.0.1', () => console.log('MIU Smart Queue API listening on port ' + port));
}
