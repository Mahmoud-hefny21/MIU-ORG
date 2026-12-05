import { admissionsData, recordAdmissionsChange } from './admissions-membership.js';
import { queueAdmissionsNotice } from './admissions-communications.js';
import { operationsAccess } from './admissions-operation-access.js';
import { cancelMovedFileRequests, operationalTicket, requestFile, updateFileRequest, updateVisitDetails, visibleFileRequests } from './admissions-handoff.js';
import { canStaffServe, defaultSettings, getService, serviceCatalog, serviceRooms, staffServiceByRole } from './service-catalog.js';
import { createReservationReport, parseReportPeriod, reportScopeForRole } from './reservation-report.js';
import { activeStaffList, availability, bookingDays, callNext, changeQueuePosition, checkIn, currentStaffTicket, lookupTicket, queueItems, queueStatus, requireCondition,
  rescheduleReservation, setStaffDuty, transferQueueEntry, updateSettings, walkIn } from './queue.js';

export function mountOperations(api, { queueClock, requireRole, push, deliverNotices }) {
  const serviceKey = (req, state) => {
    const key = req.params.service;
    requireCondition(getService(state, key), 'Unknown service.', 404);
    return key;
  };
  function requireRescheduleAccess(state, user, ticket, clock) {
    const access = operationsAccess(state, user, clock);
    const staffRooms = state.staffRooms?.[user.id];
    requireCondition(access.canWalkIn || (canStaffServe(user.role, ticket.service, getService(state, ticket.service)) &&
      (!staffRooms || staffRooms.includes(ticket.room))), 'Reservation unavailable.', 404);
    requireCondition(ticket.status === 'booked' && ticket.day >= clock.day, 'Only upcoming, unchecked-in reservations can be changed.', 409);
  }
  api.post('/operations/reschedule/lookup', async (req, res) => {
    const { code } = req.body;
    requireCondition(typeof code === 'string' && code.trim() && code.length <= 100, 'Enter a ticket number or code.');
    const state = await req.queueStore.read();
    const clock = queueClock();
    const { id, name, label, service, room, day, start } = lookupTicket(state, code, clock);
    const ticket = state.tickets.find(item => item.id === id);
    requireRescheduleAccess(state, req.user, ticket, clock);
    const days = bookingDays(clock).map(date => ({
      day: date.day, slots: availability(state, service, date).filter(slot => slot.remaining && (date.day !== day || slot.start !== start)),
    })).filter(date => date.slots.length);
    res.json({ id, name, label, room, day, start, days });
  });
  api.put('/operations/reschedule/:id', async (req, res) => {
    const ticket = await req.queueStore.change(state => {
      const clock = queueClock();
      const current = state.tickets.find(item => item.id === req.params.id);
      requireCondition(current, 'Reservation unavailable.', 404);
      requireRescheduleAccess(state, req.user, current, clock);
      const before = { day: current.day, start: current.start, label: current.label };
      rescheduleReservation(state, current, req.body, clock);
      recordAdmissionsChange(state, req.user, clock, 'reservation.rescheduled', before,
        { id: current.id, day: current.day, start: current.start, label: current.label });
      return current;
    });
    res.json({ day: ticket.day, start: ticket.start, label: ticket.label });
  });
  api.post('/operations/lookup', async (req, res) => {
    const { code } = req.body;
    requireCondition(typeof code === 'string' && code.trim().length > 0, 'Enter or scan a valid QR code.');
    const [state, accounts] = await Promise.all([req.queueStore.read(), req.accountAuth.accounts()]);
    requireCondition(operationsAccess(state, req.user, queueClock()).outside, 'Outside access required.', 403);
    res.json(lookupTicket(state, code.trim().toLowerCase(), queueClock(), accounts));
  });
  api.post('/operations/check-in', async (req, res) => {
    const { code, note = '', admitLate = false } = req.body;
    requireCondition(typeof code === 'string' && typeof note === 'string' && note.length <= 300, 'Enter a valid ticket code and note.');
    const ticket = await req.queueStore.change(state => {
      const clock = queueClock();
      requireCondition(operationsAccess(state, req.user, clock).outside, 'Outside access required.', 403);
      const ticket = checkIn(state, code.trim().toLowerCase(), note.trim(), clock, { admitLate: Boolean(admitLate) });
      if (req.body.visit !== undefined) updateVisitDetails(ticket, req.body.visit);
      if (req.body.service) transferQueueEntry(state, ticket.id, { service: req.body.service, room: req.body.room || undefined }, clock, req.user.id);
      ticket.checkedInBy = req.user.id;
      return ticket;
    });
    res.json({ label: ticket.label, name: ticket.name, room: ticket.room, checkedInAt: ticket.checkedInAt, admittedLate: Boolean(ticket.admittedLate) });
  });
  api.post('/operations/walk-ins', async (req, res) => {
    const accounts = await req.accountAuth.accounts();
    const ticket = await req.queueStore.change(state => {
      const clock = queueClock();
      requireCondition(operationsAccess(state, req.user, clock).canWalkIn, 'A published task is required to register walk-ins.', 403);
      const { visit } = updateVisitDetails({}, req.body.visit);
      const emails = new Set((state.admissions?.memberships ?? []).filter(member => member.studentId === visit.studentId).map(member => member.email));
      const account = accounts.find(item => item.role === 'student' && emails.has(item.email));
      return walkIn(state, req.user, req.body.service, { ...req.body, visit }, clock, account?.id);
    });
    res.status(201).json(operationalTicket(ticket));
  });
  api.get('/operations/reservations.xlsx', requireRole('admin', ...Object.keys(staffServiceByRole)), async (req, res) => {
    const { day } = queueClock();
    const { from, to } = parseReportPeriod(req.query);
    const [state, accounts] = await Promise.all([req.queueStore.read(), req.accountAuth.accounts()]);
    const scope = reportScopeForRole(req.user.role, state, req.user.id);
    requireCondition(scope, 'Report unavailable for this role.', 403);
    const file = await createReservationReport(state.tickets, day, accounts, { from, to, scope, catalog: serviceCatalog(state) });
    const rangeTag = from || to ? `${from || 'start'}-to-${to || day}` : day;
    res.attachment(`miu-${scope.id}-reservations-${rangeTag}.xlsx`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .send(Buffer.from(file));
  });
  api.get('/operations', async (req, res) => {
    const state = await req.queueStore.read();
    const clock = queueClock();
    const { day } = clock;
    const tickets = state.tickets.filter(ticket => ticket.day === day);
    const access = operationsAccess(state, req.user, clock);
    const catalog = serviceCatalog(state);
    const allowedRooms = state.staffRooms?.[req.user.id];
    const staffEntries = Object.entries(catalog).filter(([key, service]) => canStaffServe(req.user.role, key, service));
    requireCondition(access.available || staffEntries.length, 'You do not have access to admissions operations.', 403);
    const staffCanSee = ticket => canStaffServe(req.user.role, ticket.service, getService(state, ticket.service)) &&
      (!allowedRooms || allowedRooms.includes(ticket.room));
    const visible = tickets.filter(ticket => ticket.handoff && (access.canSee(ticket.room) || staffCanSee(ticket)));
    const handoffs = visible.map(ticket => ({ ...operationalTicket(ticket),
      canPrepare: access.canPrepare(ticket.room) && ['checked_in', 'called', 'skipped'].includes(ticket.status),
      canTransfer: access.outside || access.teamRooms.has(ticket.room) }));
    const entries = access.oversight ? Object.entries(catalog) : staffEntries;
    const queues = entries.flatMap(([key, service]) => {
      const staff = activeStaffList(state, key, null, day);
      const duty = staff.find(member => member.id === req.user.id);
      const rooms = serviceRooms(key, service).filter(room => !allowedRooms || allowedRooms.includes(room));
      const scopes = allowedRooms && !duty?.room ? rooms : [duty?.room ?? null];
      return scopes.map(room => {
        const items = queueItems(state, key, day, room);
        return { key, name: service.name, room, rooms, roomRequired: Boolean(allowedRooms), settings: state.settings[key] ?? defaultSettings,
          ...queueStatus(state, key, day, null, room), onDuty: Boolean(duty),
          currentId: currentStaffTicket(items, req.user.id)?.id ?? null,
          entries: items.filter(ticket => ['checked_in', 'skipped', 'called'].includes(ticket.status)).map(ticket => ({
            ...operationalTicket(ticket), owned: ticket.status === 'called' && (!ticket.staffId || ticket.staffId === req.user.id),
          })),
          booked: items.length, completed: items.filter(ticket => ticket.status === 'completed').length };
      });
    });
    const choices = Object.entries(catalog).map(([id, service]) => ({ id, name: service.name, mode: service.mode, rooms: serviceRooms(id, service) }));
    res.json({ day, handoffs, queues, canCheckIn: access.outside, canWalkIn: access.canWalkIn,
      canReschedule: Boolean(access.canWalkIn || staffEntries.length),
      services: access.outside || access.canWalkIn || access.teamRooms.size ? choices : [],
      fileRequests: visibleFileRequests(state, req.user, clock, visible) });
  });
  api.post('/operations/handoff/:id', async (req, res) => {
    await req.queueStore.change(state => {
      const clock = queueClock();
      const ticket = state.tickets.find(item => item.id === req.params.id && item.day === clock.day && item.handoff &&
        ['checked_in', 'called', 'skipped'].includes(item.status));
      requireCondition(ticket && operationsAccess(state, req.user, clock).canPrepare(ticket.room), 'Handoff unavailable.', 404);
      const progression = { received: ['preparing', 'ready'], preparing: ['ready'] };
      requireCondition(progression[ticket.handoff]?.includes(req.body.status), 'Handoff has already changed.', 409);
      ticket.handoff = req.body.status;
    });
    res.json({ ok: true });
  });
  api.put('/operations/handoff/:id/details', async (req, res) => {
    const ticket = await req.queueStore.change(state => {
      const clock = queueClock();
      const access = operationsAccess(state, req.user, clock);
      requireCondition(access.outside, 'Outside access required.', 403);
      const ticket = state.tickets.find(item => item.id === req.params.id && item.day === clock.day &&
        ['booked', 'checked_in'].includes(item.status));
      requireCondition(ticket, 'Visit unavailable.', 404);
      requireCondition(req.body.revision === undefined || req.body.revision === (ticket.visitRevision ?? 0),
        'Visit details changed. Reopen the form and try again.', 409);
      const previousRoom = ticket.room;
      const previousRequirement = ticket.fileRequirement;
      updateVisitDetails(ticket, req.body);
      if (req.body.service !== undefined) {
        transferQueueEntry(state, ticket.id, { service: req.body.service, room: req.body.room }, clock, req.user.id);
        cancelMovedFileRequests(state, req.user, ticket, previousRoom, previousRequirement, clock);
      }
      return ticket;
    });
    res.json(operationalTicket(ticket));
  });
  api.post('/operations/handoff/:id/file', async (req, res) => {
    const { request, notices } = await req.queueStore.change(state => {
      const clock = queueClock();
      const request = requestFile(state, req.user, req.params.id, clock);
      const data = admissionsData(state);
      const offset = data.notices?.length ?? 0;
      const emails = data.memberships.filter(member => member.teamId === request.teamId && member.seasonId === request.seasonId &&
        member.active && ['leader', 'assistant'].includes(member.role)).map(member => member.email);
      queueAdmissionsNotice(state, clock, { key: 'file:' + request.id, emails,
        title: 'Admissions file request', message: 'Open Operations to review the request for ' + request.room + '.' });
      return { request, notices: (data.notices ?? []).slice(offset) };
    });
    await deliverNotices(req, notices);
    res.status(201).json(request);
  });
  api.put('/operations/files/:id', async (req, res) => {
    res.json(await req.queueStore.change(state => updateFileRequest(state, req.user, req.params.id, req.body.status, queueClock())));
  });
  api.post('/operations/transfers/:id', async (req, res) => {
    const ticket = await req.queueStore.change(state => {
      const clock = queueClock();
      const access = operationsAccess(state, req.user, clock);
      const original = state.tickets.find(item => item.id === req.params.id);
      requireCondition(original && (access.outside || access.teamRooms.has(original.room)) &&
        (access.outside || access.teamRooms.has(req.body.room)), 'Transfer unavailable.', 404);
      requireCondition(req.body.revision === undefined || req.body.revision === (original.visitRevision ?? 0),
        'Visit details changed. Reopen the form and try again.', 409);
      const previous = { room: original.room, service: original.service, fileRequirement: original.fileRequirement, label: original.label };
      const result = transferQueueEntry(state, original.id, req.body, clock, req.user.id);
      result.visitRevision = (result.visitRevision ?? 0) + 1;
      cancelMovedFileRequests(state, req.user, result, previous.room, previous.fileRequirement, clock);
      recordAdmissionsChange(state, req.user, clock, 'queue.transferred', previous,
        { id: result.id, room: result.room, service: result.service, label: result.label });
      return result;
    });
    res.json(operationalTicket(ticket));
  });
  function staffRoom(state, user, key, service, requested, { requireRoom = true } = {}) {
    requireCondition(canStaffServe(user.role, key, service), 'You do not have access to this service queue.', 403);
    const assigned = state.staffRooms?.[user.id];
    const duty = activeStaffList(state, key, null, queueClock().day).find(member => member.id === user.id);
    const room = requested ?? duty?.room ?? null;
    requireCondition((!room && (!assigned || !requireRoom)) ||
      (serviceRooms(key, service).includes(room) && (!assigned || assigned.includes(room))), 'You do not have access to this room.', 403);
    return room;
  }
  api.post('/operations/queues/:service/duty', requireRole(...Object.keys(staffServiceByRole)), async (req, res) => {
    requireCondition(typeof req.body.active === 'boolean', 'Specify whether you are on duty.');
    const staff = await req.queueStore.change(state => {
      const key = serviceKey(req, state);
      const room = staffRoom(state, req.user, key, getService(state, key), req.body.room, { requireRoom: req.body.active });
      const current = queueItems(state, key, queueClock().day).find(ticket => ticket.status === 'called' && ticket.staffId === req.user.id);
      requireCondition(!current || (req.body.active && (!room || current.room === room)), 'Complete or skip the active entry before leaving the room.', 409);
      return setStaffDuty(state, key, req.user, req.body.active, Date.now(), room, queueClock().day);
    });
    res.json({ onDuty: req.body.active, staffWorking: staff.length });
  });
  api.post('/operations/queues/:service/next', requireRole(...Object.keys(staffServiceByRole)), async (req, res) => {
    const ticket = await req.queueStore.change(state => {
      const key = serviceKey(req, state);
      const room = staffRoom(state, req.user, key, getService(state, key));
      const clock = queueClock();
      setStaffDuty(state, key, req.user, true, Date.now(), room, clock.day);
      return callNext(state, key, req.body.currentId, clock, Date.now(), { staffId: req.user.id, room });
    });
    await push.queueCalled(ticket).catch(error => console.error('OneSignal:', error.message));
    res.json({ nowServing: ticket?.label || null });
  });
  api.post('/operations/queues/:service/entries/:id', requireRole(...Object.keys(staffServiceByRole)), async (req, res) => {
    const ticket = await req.queueStore.change(state => {
      const key = serviceKey(req, state);
      const room = staffRoom(state, req.user, key, getService(state, key));
      return changeQueuePosition(state, key, req.params.id, req.body.action, req.user.id, queueClock(), room);
    });
    res.json(operationalTicket(ticket));
  });
  api.put('/operations/queues/:service/settings', requireRole('admin', 'admissions_office'), async (req, res) => {
    res.json(await req.queueStore.change(state => updateSettings(state, serviceKey(req, state), req.body, queueClock())));
  });
}
