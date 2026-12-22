import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { fileURLToPath } from 'node:url';
import { createStore, databaseSettings } from './store.js';
import { createAuth, publicUser } from './auth.js';
import { mountAdmin } from './admin.js';
import { mountAdmissions } from './admissions.js';
import { linkedMemberships, verifiedStudentEmail } from './admissions-membership.js';
import { getService, serviceCatalog, serviceOpenTo, staffServiceByRole } from './service-catalog.js';
import { createPush } from './push.js';
import { clientConfig, pushSettings } from './client-config.js';
import { renderTicketQr } from './qr.js';
import { canReleaseQueueNumber, canRestoreQueueNumber } from './queue-numbering.js';
import { brandImageUrl } from './media.js';
import { mountOperations } from './operations.js';
import { mountAdmissionPortal, redeemPortalLink } from './admission-portal.js';
import { arrivalHours, arrivalQrExpired, arrivalRoomClosed, remainingDayCapacity, bookingDays, cairoNow, dayBookingState, queueStatus, requireCondition, requireLocalBooking, reserve, rooms, setStaffDuty } from './queue.js';
import { customerProfile, saveCustomerProfile } from './customer-profile.js';
import { formatMiuId, miuIdFromLogin } from '../src/miu-id.js';

export async function createApp(env = process.env, { store: injectedStore, accounts, clock: queueClock = cairoNow } = {}) {
  const store = injectedStore || await createStore(env.APP_MODE || 'local', databaseSettings(env));
  const auth = createAuth({ pool: store.pool, accounts, googleClientId: env.GOOGLE_CLIENT_ID, secure: env.COOKIE_SECURE === 'true' });
  await auth.retireLegacyUshers();
  async function sessionView(user) {
    if (!user) return null;
    const linkable = verifiedStudentEmail(user) || user.role === 'applicant';
    const state = linkable ? await store.read() : null;
    const admissions = verifiedStudentEmail(user) && linkedMemberships(state, user).length > 0;
    const decision = state?.portalApplicants?.[user.id]?.decision;
    const miuId = miuIdFromLogin(user)?.miuId;
    return { ...publicUser(user), ...(miuId && { miuId }), ...(admissions && { admissions }), ...(decision && { decision }) };
  }
  const push = createPush(pushSettings(env));
  async function deliverNotices(req, notices) {
    if (!push.config || !notices.length) return;
    try {
      const accounts = await req.accountAuth.accounts();
      const ids = new Map(accounts.filter(account => account.role === 'student').map(account => [account.email, account.id]));
      await Promise.all(notices.map(notice => push.admissionsNotice(notice.recipients.map(email => ids.get(email)).filter(Boolean), notice)));
    } catch (error) { console.error('Admissions notification delivery:', error.message); }
  }
  const app = express();
  const api = express.Router();
  const origins = (env.APP_ORIGINS || ('http://localhost:5173,http://localhost:' + (env.PORT || 3001))).split(',').map(value => value.trim().replace(/\/+$/, '')).filter(Boolean);
  if (env.VERCEL_URL) origins.push('https://' + env.VERCEL_URL);
  if (env.VERCEL_BRANCH_URL) origins.push('https://' + env.VERCEL_BRANCH_URL);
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
  api.use('/admissions/import/preview', express.json({ limit: '2mb' }));
  api.use(express.json({ limit: '16kb' }));
  mountAdmissionPortal(api, { store, auth, queueClock, key: env.ADMISSION_PORTAL_KEY,
    siteUrl: (env.PUBLIC_URL || origins[0]).trim().replace(/\/+$/, '') });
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
    res.json({ user: await sessionView(await auth.read(req)) });
  });
  api.post('/session/password', signInLimit, async (req, res) => {
    const user = await auth.password(req.body.username, req.body.password);
    await auth.session(req, res, user);
    // The full session view, so an usher sees the Usher button straight after signing in.
    res.json({ user: await sessionView(user) });
  });
  api.post('/session/google', signInLimit, async (req, res) => {
    const user = await auth.google(req.body.credential);
    await auth.session(req, res, user);
    res.json({ user: await sessionView(user) });
  });
  // No sign-in limit: the link cannot be guessed, and many applicants share the campus network.
  api.post('/session/portal', async (req, res) => {
    const { accountId, path } = await redeemPortalLink(store, req.body.token);
    await auth.session(req, res, await auth.applicant(accountId));
    res.json({ path });
  });
  api.post('/session/logout', async (req, res) => {
    const user = await auth.read(req);
    if (user && Object.hasOwn(staffServiceByRole, user.role)) {
      await store.change(state => {
        const now = queueClock();
        requireCondition(!state.tickets.some(ticket => ticket.day === now.day && ticket.status === 'called' && ticket.staffId === user.id),
          'Finish, hold or transfer your current student before signing out.', 409);
        for (const [service, staff] of Object.entries(state.activeStaff ?? {})) {
          if (staff[user.id] && getService(state, service)) setStaffDuty(state, service, user, false, Date.now(), null, now.day, now);
        }
      });
    }
    await auth.logout(req, res);
    res.json({ ok: true });
  });
  api.use(async (req, res, next) => {
    req.user = await auth.read(req);
    requireCondition(req.user, 'Sign in to continue.', 401);
    req.queueStore = store;
    req.accountAuth = auth;
    next();
  });
  const requireRole = (...roles) => (req, res, next) => {
    requireCondition(roles.includes(req.user.role), 'You do not have access to this action.', 403);
    next();
  };
  api.use(['/admissions', '/operations'], rateLimit({
    windowMs: 60_000, limit: 180, keyGenerator: req => req.user.id,
    skip: req => ['GET', 'HEAD'].includes(req.method),
    message: { error: 'Too many updates. Wait a minute and try again.' },
  }));
  mountAdmin(api, { queueClock, requireRole });
  mountAdmissions(api, queueClock, deliverNotices);
  const serviceKey = (req, state) => {
    const key = req.params.service;
    requireCondition(getService(state, key), 'Unknown service.', 404);
    return key;
  };
  const serializeTicket = (state, ticket) => {
    const { token, id, service, label, day, start, end, room, status, checkedInAt, admittedLate, replacedAt, visit, note, test } = ticket;
    const now = queueClock();
    return {
      token, id, service, serviceName: getService(state, service)?.name, label, day, start, end, room, status,
      qrExpired: arrivalQrExpired(state, ticket, now),
      checkInClosed: status === 'booked' && arrivalRoomClosed(state, ticket, now),
      ...(checkedInAt && { checkedInAt }),
      ...(admittedLate && { admittedLate }),
      ...(replacedAt && { replacedAt }),
      ...(visit?.studentId && { studentId: formatMiuId(visit.studentId) }),
      ...(visit && { visit }),
      ...(note && { note }),
      ...(test && { test: { ...test, instructions: getService(state, service)?.instructions } }),
      ...queueStatus(state, service, day, ticket, undefined, now),
    };
  };

  const eligibleServices = (state, role, user) => Object.entries(serviceCatalog(state))
      .filter(([id, service]) => service.role === role && serviceOpenTo(state, user, id))
      .map(([id, { name, description, location, mode, onlineUrl, instructions, routing, role, prefix }]) =>
        ({ id, name, description, location, mode, onlineUrl, instructions, role, prefix, routed: Boolean(routing?.length) }));
  api.get('/services', async (req, res) => {
    res.json(eligibleServices(await req.queueStore.read(), req.user.role, req.user));
  });
  const closingMinute = Number(arrivalHours.end.slice(0, 2)) * 60 + Number(arrivalHours.end.slice(3));
  const serviceAvailability = (state, key, user) => {
    const now = queueClock();
    const closedToday = now.minute >= closingMinute;
    const days = bookingDays(now)
      .filter(day => !(closedToday && day.day === now.day))
      .map(day => ({
        day: day.day,
        remaining: remainingDayCapacity(state, key, day),
        ...(user && { bookingState: dayBookingState(state, user, key, day.day, now) }),
      }));
    return { day: now.day, closedToday, settings: arrivalHours,
      bookingDays: days,
      rooms: key === 'registrar' ? rooms : null, ...queueStatus(state, key, now.day, null, null, now),
      // Each room has its own staff and line, so the page shows the wait for the room the student's system goes to.
      roomQueues: key === 'registrar'
        ? Object.fromEntries([...new Set(Object.values(rooms))].map(room => [room, queueStatus(state, key, now.day, null, room, now)])) : null };
  };
  function customerWorkspaceRole(req) {
    const { role } = req.params;
    requireCondition(['student', 'applicant'].includes(role), 'Workspace unavailable.', 404);
    return role;
  }
  function workspaceServiceKey(req, state, role) {
    const key = serviceKey(req, state);
    requireCondition(getService(state, key).role === role, 'Service unavailable in this workspace.', 404);
    return key;
  }
  api.get('/admin/customer-services/:role{/:service}', requireRole('admin'), async (req, res) => {
    const role = customerWorkspaceRole(req);
    const state = await req.queueStore.read();
    if (!req.params.service) return res.json(eligibleServices(state, role, req.user));
    res.json(serviceAvailability(state, workspaceServiceKey(req, state, role), req.user));
  });
  api.post('/admin/customer-services/:role/:service/reservations', requireRole('admin'), async (req, res) => {
    const role = customerWorkspaceRole(req);
    const ticket = await req.queueStore.change(state => {
      const key = workspaceServiceKey(req, state, role);
      const reservation = reserve(state, { ...req.user, role }, key, req.body, queueClock());
      reservation.bookingAudience ??= role;
      return reservation;
    });
    res.status(201).json({ id: ticket.id });
  });
  api.get('/admin/customer-tickets/:role', requireRole('admin'), async (req, res) => {
    const role = customerWorkspaceRole(req);
    const state = await req.queueStore.read();
    res.json(state.tickets.filter(ticket => ticket.accountId === req.user.id && ticket.bookingAudience === role)
      .reverse().map(ticket => serializeTicket(state, ticket)));
  });
  api.get('/services/:service', async (req, res) => {
    const state = await req.queueStore.read();
    const key = serviceKey(req, state);
    requireCondition(getService(state, key).role === req.user.role && serviceOpenTo(state, req.user, key), 'Service unavailable for this account.', 403);
    res.json(serviceAvailability(state, key, req.user));
  });
  api.post('/services/:service/reservations', async (req, res) => {
    const ticket = await req.queueStore.change(state => reserve(state, req.user, serviceKey(req, state), req.body, queueClock()));
    res.status(201).json({ id: ticket.id });
  });
  api.get('/profile/details', async (req, res) => {
    res.json(customerProfile(await req.queueStore.read(), req.user));
  });
  api.post('/profile/details', async (req, res) => {
    res.json(await req.queueStore.change(state => saveCustomerProfile(state, req.user, req.body)));
  });
  api.get('/tickets', async (req, res) => {
    const state = await req.queueStore.read();
    res.json(state.tickets.filter(item => item.accountId === req.user.id).reverse().map(ticket => serializeTicket(state, ticket)));
  });
  api.post('/tickets/:id/cancel', async (req, res) => {
    await req.queueStore.change(state => {
      const ticket = state.tickets.find(item => item.id === req.params.id && item.accountId === req.user.id);
      requireCondition(ticket, 'Ticket not found.', 404);
      requireLocalBooking(ticket);
      if (ticket.status === 'cancelled') return;
      requireCondition(ticket.status === 'booked' && ticket.day >= queueClock().day, 'Only upcoming reservations can be cancelled before check-in.', 409);
      requireCondition(ticket.day === req.body.day && ticket.start === req.body.start, 'Your reservation changed. Review the updated date and try again.', 409);
      ticket.status = 'cancelled';
      ticket.cancelledAt = Date.now();
      ticket.numberReleased = canReleaseQueueNumber(state, ticket);
    });
    res.json({ ok: true });
  });
  api.post('/tickets/:id/restore', async (req, res) => {
    await req.queueStore.change(state => {
      const ticket = state.tickets.find(item => item.id === req.params.id && item.accountId === req.user.id);
      requireCondition(ticket, 'Ticket not found.', 404);
      requireLocalBooking(ticket);
      if (ticket.status === 'booked') return;
      const now = queueClock();
      requireCondition(ticket.status === 'cancelled' && ticket.day >= now.day, 'This reservation can no longer be restored.', 409);
      requireCondition(canRestoreQueueNumber(state, ticket), 'This ticket number has already been reassigned.', 409);
      const conflict = state.tickets.find(item =>
        item.id !== ticket.id &&
        item.accountId === req.user.id &&
        item.service === ticket.service &&
        !['replaced', 'cancelled'].includes(item.status) &&
        (item.day === ticket.day || (item.status === 'booked' && item.day >= now.day)),
      );
      requireCondition(!conflict, 'You already have another active reservation for this service.', 409);
      requireCondition(remainingDayCapacity(state, ticket.service, { day: ticket.day, minute: 0 }), 'That arrival day is no longer available.', 409);
      requireCondition(ticket.day !== now.day || now.minute < closingMinute, 'Visiting hours have ended.', 409);
      ticket.status = 'booked';
      delete ticket.cancelledAt;
      delete ticket.numberReleased;
    });
    res.json({ ok: true });
  });
  api.get('/tickets/:id/qr', async (req, res) => {
    const state = await req.queueStore.read();
    const ticket = state.tickets.find(item => item.id === req.params.id && item.accountId === req.user.id);
    requireCondition(ticket, 'Ticket not found.', 404);
    requireCondition(ticket.status !== 'cancelled', 'This reservation was cancelled.', 409);
    requireCondition(ticket.status === 'booked' && !arrivalQrExpired(state, ticket, queueClock()), 'This arrival QR pass is no longer active.', 409);
    res.set('Cache-Control', 'no-store');
    res.type('png').send(await renderTicketQr(ticket.token, ticket.day));
  });
  api.get('/push', (req, res) => res.json({ alias: push.alias(req.user.id) }));
  mountOperations(api, { queueClock, requireRole, push, deliverNotices });
  api.use((req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  const clientDirectory = fileURLToPath(new URL('../dist/', import.meta.url));
  app.get('/brand/:filename', (req, res, next) => {
    const url = brandImageUrl(env, req.params.filename);
    if (!url) return next();
    res.redirect(url);
  });
  app.use(express.static(clientDirectory, {
    setHeaders(res, file) {
      if (file.endsWith('index.html') || file.endsWith('app-worker.js')) res.set('Cache-Control', 'no-cache');
    },
  }));
  app.get(['/home', '/help', '/profile', '/admissions', '/sign-in{/:panel}', '/services{/:service}{/book}', '/tickets{/:id}', '/staff{/:view}'], (req, res) => {
    res.set('Cache-Control', 'no-cache').sendFile('index.html', { root: clientDirectory });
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
  const local = !process.argv.includes('--hosted');
  const env = local ? {
    ...process.env,
    PORT: '5173',
    APP_ORIGINS: 'http://localhost:5173',
  } : process.env;
  const app = await createApp(env);
  const port = Number(env.PORT || 3001);
  app.listen(port, local ? 'localhost' : env.BIND_HOST || '127.0.0.1',
    () => console.log('MIU Smart Queue listening on port ' + port));
}
