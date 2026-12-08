import { activeBackups, admissionsData, recordAdmissionsChange } from './admissions-membership.js';
import { miuIdFromLogin, sameMiuId } from '../src/miu-id.js';
import { queueAdmissionsNotice } from './admissions-communications.js';
import { operationsAccess } from './admissions-operation-access.js';
import { cancelMovedFileRequests, operationalTicket, requestFile, updateFileRequest, updateVisitDetails, visibleFileRequests } from './admissions-handoff.js';
import { canStaffServe, getService, serviceCatalog, serviceRooms, staffServiceByRole } from './service-catalog.js';
import { createReservationReport, parseReportPeriod, reportScopeForRole } from './reservation-report.js';
import { activeStaffList, arrivalHours, remainingDayCapacity, dailyCapacity, bookingDays, callNext, changeQueuePosition, checkIn, currentStaffTicket, lookupTicket, queueItems, queueStatus, requireCondition,
  rescheduleReservation, setStaffDuty, setStaffPause, transferCurrent, transferQueueEntry, updateSettings, walkIn } from './queue.js';

export function mountOperations(api, { queueClock, requireRole, push, deliverNotices }) {
  const serviceKey = (req, state) => {
    const key = req.params.service;
    requireCondition(getService(state, key), 'Unknown service.', 404);
    return key;
  };
  function requireRescheduleAccess(state, user, ticket, clock) {
    const access = operationsAccess(state, user, clock);
    const staffRooms = state.staffRooms?.[user.id];
    requireCondition(access.canReschedule || (canStaffServe(user.role, ticket.service, getService(state, ticket.service)) &&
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
    const days = bookingDays(clock).filter(date => date.day !== day && remainingDayCapacity(state, service, date))
      .map(({ day }) => day);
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
    const clock = queueClock();
    requireCondition(operationsAccess(state, req.user, clock).outside, 'Outside access required.', 403);
    res.json(lookupTicket(state, code.trim().toLowerCase(), clock, accounts, { arrival: true }));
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
      const emails = new Set((state.admissions?.memberships ?? []).filter(member => sameMiuId(member.studentId, visit.studentId)).map(member => member.email));
      const account = visit.studentId && accounts.find(item => item.role === 'student' &&
        (emails.has(item.email) || sameMiuId(miuIdFromLogin(item)?.miuId, visit.studentId)));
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
      canTransfer: access.desk || access.teamRooms.has(ticket.room) }));
    const entries = access.oversight ? Object.entries(catalog) : staffEntries;
    const queues = entries.flatMap(([key, service]) => {
      const staff = activeStaffList(state, key, null, day);
      const duty = staff.find(member => member.id === req.user.id);
      const rooms = serviceRooms(key, service).filter(room => !allowedRooms || allowedRooms.includes(room));
      const scopes = allowedRooms && !duty?.room ? rooms : [duty?.room ?? null];
      return scopes.map(room => {
        const items = queueItems(state, key, day, room);
        const current = currentStaffTicket(items, req.user.id);
        // Colleagues on the same room and service: ticket numbers and timings only, never their students' details.
        const team = activeStaffList(state, key, room, day).map(member => {
          const serving = items.find(ticket => ticket.status === 'called' && ticket.staffId === member.id);
          return { id: member.id, name: member.name, paused: Boolean(member.paused), since: member.since, you: member.id === req.user.id,
            current: serving?.label ?? null, servingSince: serving ? serving.startedAt ?? serving.calledAt : null,
            completed: items.filter(ticket => ticket.status === 'completed' && ticket.staffId === member.id).length };
        });
        return { key, name: service.name, room, rooms, roomRequired: Boolean(allowedRooms), settings: { ...arrivalHours, capacity: dailyCapacity(state, key) },
          ...queueStatus(state, key, day, null, room, clock), onDuty: Boolean(duty), paused: Boolean(duty?.paused), team,
          currentId: current?.id ?? null,
          cancelled: items.filter(ticket => ticket.status === 'cancelled' && !ticket.numberReleased)
            .map(({ id, label }) => ({ id, label })),
          entries: items.filter(ticket => ['checked_in', 'skipped'].includes(ticket.status) ||
            ticket.status === 'called' && (!ticket.staffId || ticket.staffId === req.user.id || access.oversight)).map(ticket => ({
            ...operationalTicket(ticket), owned: ticket.status === 'called' && (!ticket.staffId || ticket.staffId === req.user.id),
          })),
          booked: items.filter(ticket => !['cancelled', 'replaced'].includes(ticket.status)).length,
          completed: items.filter(ticket => ticket.status === 'completed').length,
          servedByYou: items.filter(ticket => ticket.status === 'completed' && ticket.staffId === req.user.id).length };
      });
    });
    const choices = Object.entries(catalog).map(([id, service]) => ({ id, name: service.name, mode: service.mode, rooms: serviceRooms(id, service) }));
    res.json({ day, handoffs, queues, canCheckIn: access.outside, canEditVisits: access.desk, canWalkIn: access.canWalkIn,
      canReschedule: Boolean(access.canReschedule || staffEntries.length),
      services: access.outside || access.canWalkIn || access.teamRooms.size || staffEntries.length ? choices : [],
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
      if (req.body.status === 'ready') ticket.preparedBy = req.user.id;
    });
    res.json({ ok: true });
  });
  api.put('/operations/handoff/:id/details', async (req, res) => {
    const ticket = await req.queueStore.change(state => {
      const clock = queueClock();
      const access = operationsAccess(state, req.user, clock);
      requireCondition(access.desk, 'Outside desk access required.', 403);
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
      const backups = new Set(activeBackups(state, request.teamId, request.seasonId, clock.day).map(backup => backup.memberId));
      const emails = data.memberships.filter(member => member.teamId === request.teamId && member.seasonId === request.seasonId &&
        member.active && (['leader', 'assistant'].includes(member.role) || backups.has(member.id))).map(member => member.email);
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
      requireCondition(original && (access.desk || access.teamRooms.has(original.room)) &&
        (access.desk || access.teamRooms.has(req.body.room)), 'Transfer unavailable.', 404);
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
      const clock = queueClock();
      const current = queueItems(state, key, clock.day).find(ticket => ticket.status === 'called' && ticket.staffId === req.user.id);
      requireCondition(!current || (req.body.active && (!room || current.room === room)), 'Complete or skip the active entry before leaving the room.', 409);
      return setStaffDuty(state, key, req.user, req.body.active, Date.now(), room, clock.day, clock);
    });
    res.json({ onDuty: req.body.active, staffWorking: staff.length });
  });
  api.post('/operations/queues/:service/next', requireRole(...Object.keys(staffServiceByRole)), async (req, res) => {
    const ticket = await req.queueStore.change(state => {
      const key = serviceKey(req, state);
      const room = staffRoom(state, req.user, key, getService(state, key));
      const clock = queueClock();
      const duty = activeStaffList(state, key, null, clock.day).find(member => member.id === req.user.id);
      requireCondition(!duty?.paused, 'You are on a break. Resume work to call students.', 409);
      if (!duty) setStaffDuty(state, key, req.user, true, Date.now(), room, clock.day, clock);
      return callNext(state, key, req.body.currentId, clock, Date.now(), { staffId: req.user.id, room });
    });
    await push.queueCalled(ticket).catch(error => console.error('OneSignal:', error.message));
    res.json({ nowServing: ticket?.label || null });
  });
  api.post('/operations/queues/:service/break', requireRole(...Object.keys(staffServiceByRole)), async (req, res) => {
    requireCondition(typeof req.body.paused === 'boolean', 'Choose break or resume.');
    const member = await req.queueStore.change(state => {
      const key = serviceKey(req, state);
      staffRoom(state, req.user, key, getService(state, key));
      return setStaffPause(state, key, req.user, req.body.paused, queueClock().day);
    });
    res.json({ paused: member.paused });
  });
  api.post('/operations/queues/:service/entries/:id', requireRole(...Object.keys(staffServiceByRole)), async (req, res) => {
    const { action } = req.body;
    const ticket = await req.queueStore.change(state => {
      const key = serviceKey(req, state);
      const room = staffRoom(state, req.user, key, getService(state, key));
      const clock = queueClock();
      if (action === 'call') {
        const duty = activeStaffList(state, key, null, clock.day).find(member => member.id === req.user.id);
        requireCondition(duty && !duty.paused, 'Start serving (and resume from a break) before calling a student.', 409);
      }
      if (action === 'transfer') {
        const service = req.body.service ?? key;
        requireCondition(getService(state, service), 'Choose a valid service.');
        return transferCurrent(state, key, req.params.id, req.user.id, { service, room: req.body.room || undefined }, clock, room);
      }
      return changeQueuePosition(state, key, req.params.id, action, req.user.id, clock, room);
    });
    if (['call', 'recall'].includes(action)) await push.queueCalled(ticket).catch(error => console.error('OneSignal:', error.message));
    res.json(operationalTicket(ticket));
  });
  api.put('/operations/queues/:service/settings', requireRole('admin', 'admissions_office'), async (req, res) => {
    res.json(await req.queueStore.change(state => updateSettings(state, serviceKey(req, state), req.body, queueClock())));
  });
}
