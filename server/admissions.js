import { admissionsData, admissionsOverview, canManageTeam, canOverseeAdmissions, changeMembership, createSeason, createTeam,
  recordAdmissionsChange } from './admissions-membership.js';
import { confirmMembershipImport, membershipTemplate, previewMembershipImport } from './admissions-import.js';
import { requireCondition } from './queue.js';
import { createTask, updateTask, grantCoverage, markHere, markPresence, requestCorrection, reviewCorrection, saveBackup, saveBatch, saveDailyTasks, schedulingOverview } from './admissions-scheduling.js';
import { memberActivity, memberActivityReport } from './admissions-activity.js';
import { attendanceWorkbook } from './admissions-attendance-report.js';
import { operationsAccess } from './admissions-operation-access.js';
import { canStaffServe, getService, saveService, serviceCatalog, serviceRooms } from './service-catalog.js';
import { normalizeRoomNumbering } from './queue-numbering.js';
import { communicationsOverview, markNoticesRead, postAnnouncement, queueAdmissionsNotice, recordEventDay, saveEvent, userNotices } from './admissions-communications.js';
import { admissionsDashboard, admissionsDashboardReport } from './admissions-dashboard.js';

export function mountAdmissions(api, clock, deliverNotices) {
  api.get('/admissions/dashboard', async (req, res) => {
    res.json(admissionsDashboard(await req.queueStore.read(), req.user, clock(), req.query.day));
  });
  api.get('/admissions/dashboard.xlsx', async (req, res) => {
    const data = admissionsDashboard(await req.queueStore.read(), req.user, clock(), req.query.day);
    res.attachment('miu-admissions-operations.xlsx').send(Buffer.from(await admissionsDashboardReport(data)));
  });
  api.get('/admissions/membership-history', async (req, res) => {
    const { teamId, seasonId } = req.query;
    const state = await req.queueStore.read();
    requireCondition(canManageTeam(state, req.user, teamId, seasonId, clock().day), 'Team management access required.', 403);
    res.json(admissionsData(state).audit.filter(entry => ['membership.changed', 'membership.imported'].includes(entry.action) &&
      entry.after.teamId === teamId && entry.after.seasonId === seasonId).slice(-100).reverse());
  });
  api.get('/admissions', async (req, res) => {
    const state = await req.queueStore.read();
    const now = clock();
    const access = operationsAccess(state, req.user, now);
    res.json({
      ...admissionsOverview(state, req.user, now),
      day: now.day,
      operations: access.available,
      // Room tasks open their room first; any other task opens check-in. No task: no tools.
      ...(access.available && { primaryOperation: access.personalRooms.size ? 'handoffs' : access.outside ? 'check-in' :
        access.teamRooms.size || !access.canWalkIn ? 'handoffs' : 'walk-in', rooms: [...access.personalRooms] }),
    });
  });
  api.get('/admissions/activity', async (req, res) => {
    res.json(memberActivity(await req.queueStore.read(), req.user, await req.accountAuth.accounts(), req.query, clock()));
  });
  api.get('/admissions/activity.xlsx', async (req, res) => {
    const activity = memberActivity(await req.queueStore.read(), req.user, await req.accountAuth.accounts(), req.query, clock());
    res.attachment('miu-admissions-member-activity.xlsx').send(Buffer.from(await memberActivityReport(activity)));
  });
  api.get('/admissions/configuration', async (req, res) => {
    requireCondition(req.user.role === 'admin', 'Only Admin can change services and rooms.', 403);
    const state = await req.queueStore.read();
    const services = serviceCatalog(state);
    res.json({ services, numbering: state.roomNumbering ?? {}, staffRooms: state.staffRooms ?? {},
      operationalDayStart: admissionsData(state).operationalDayStart ?? 0,
      rooms: [...new Set(Object.entries(services).flatMap(([id, service]) => serviceRooms(id, service)))],
      staff: (await req.accountAuth.accounts()).filter(account => ['registrar', 'advising_staff', 'finance_staff'].includes(account.role))
        .map(({ id, name, role }) => ({ id, name, role })) });
  });
  api.put('/admissions/configuration/operational-day', async (req, res) => {
    requireCondition(req.user.role === 'admin', 'Only Admin can change services and rooms.', 403);
    const { start } = req.body;
    requireCondition(typeof start === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(start), 'Enter a valid Cairo time.');
    const minutes = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
    res.json(await req.queueStore.change(state => {
      const data = state.admissions ??= admissionsData(state);
      const previous = data.operationalDayStart ?? 0;
      data.operationalDayStart = minutes;
      return recordAdmissionsChange(state, req.user, clock(), 'operations.day_boundary.saved', previous, minutes);
    }));
  });
  api.put('/admissions/configuration/services/:key', async (req, res) => {
    requireCondition(req.user.role === 'admin', 'Only Admin can change services and rooms.', 403);
    res.json(await req.queueStore.change(state => {
      const previous = getService(state, req.params.key);
      const next = saveService(state, req.params.key, req.body);
      return recordAdmissionsChange(state, req.user, clock(), 'service.saved', previous, next);
    }));
  });
  api.put('/admissions/configuration/numbering', async (req, res) => {
    requireCondition(req.user.role === 'admin', 'Only Admin can change services and rooms.', 403);
    res.json(await req.queueStore.change(state => {
      const { room } = req.body;
      requireCondition(Object.entries(serviceCatalog(state)).some(([key, service]) => serviceRooms(key, service).includes(room)),
        'Choose an existing service room.');
      const next = normalizeRoomNumbering(state, room, req.body);
      const rules = state.roomNumbering ??= Object.create(null);
      const previous = Object.hasOwn(rules, room) ? rules[room] : null;
      Object.defineProperty(rules, room, { value: next, enumerable: true, configurable: true, writable: true });
      return recordAdmissionsChange(state, req.user, clock(), 'room.numbering.saved', previous, { room, ...next });
    }));
  });
  api.put('/admissions/configuration/staff-rooms', async (req, res) => {
    requireCondition(req.user.role === 'admin', 'Only Admin can change services and rooms.', 403);
    const { accountId, rooms } = req.body;
    const account = (await req.accountAuth.accounts()).find(item => item.id === accountId);
    requireCondition(account && ['registrar', 'advising_staff', 'finance_staff'].includes(account.role), 'Choose an existing staff member.');
    res.json(await req.queueStore.change(state => {
      const allowed = Object.entries(serviceCatalog(state)).filter(([key, service]) => canStaffServe(account.role, key, service))
        .flatMap(([key, service]) => serviceRooms(key, service));
      requireCondition(Array.isArray(rooms) && rooms.length > 0 && rooms.length <= 50 && rooms.every(room => allowed.includes(room)),
        'Choose authorized rooms for this staff member.');
      requireCondition(!state.tickets.some(ticket => ticket.status === 'called' && ticket.staffId === accountId && ticket.day === clock().day &&
        !rooms.includes(ticket.room)), 'Complete the active service before changing room access.', 409);
      const map = state.staffRooms ??= {};
      const previous = map[accountId] ?? null;
      map[accountId] = [...new Set(rooms)];
      for (const team of Object.values(state.activeStaff ?? {})) {
        if (team[accountId] && !rooms.includes(team[accountId].room)) delete team[accountId];
      }
      return recordAdmissionsChange(state, req.user, clock(), 'staff.rooms.saved', previous, { accountId, rooms: map[accountId] });
    }));
  });
  api.post('/admissions/teams', async (req, res) => {
    res.status(201).json(await req.queueStore.change(state => createTeam(state, req.user, req.body, clock())));
  });
  api.post('/admissions/quick-setup', async (req, res) => {
    requireCondition(canOverseeAdmissions(req.user), 'Admissions Office access required.', 403);
    res.json(await req.queueStore.change(state => {
      const now = clock();
      const data = admissionsData(state);
      const team = req.body.name === undefined
        ? data.teams[0] ?? createTeam(state, req.user, { name: 'Admissions Ushers' }, now)
        : createTeam(state, req.user, req.body, now);
      const season = data.seasons.find(item => item.start <= now.day && item.end >= now.day) ?? createSeason(state, req.user, {
        name: 'General Admissions (' + now.day + ')',
        start: now.day, end: '9999-12-31',
      }, now);
      return { teamId: team.id, seasonId: season.id };
    }));
  });
  api.post('/admissions/seasons', async (req, res) => {
    res.status(201).json(await req.queueStore.change(state => createSeason(state, req.user, req.body, clock())));
  });
  api.put('/admissions/memberships', async (req, res) => {
    const accounts = await req.accountAuth.accounts();
    res.json(await req.queueStore.change(state => changeMembership(state, req.user, req.body, clock(), accounts)));
  });
  api.get('/admissions/import/template', async (req, res) => {
    const state = await req.queueStore.read();
    const now = clock();
    const scope = admissionsOverview(state, req.user, now);
    requireCondition(canOverseeAdmissions(req.user) || scope.managedScopes.length, 'Team management access required.', 403);
    res.attachment('miu-admissions-members.xlsx').send(Buffer.from(await membershipTemplate(state, req.user, req.query, now)));
  });
  api.post('/admissions/import/preview', async (req, res) => {
    const accounts = await req.accountAuth.accounts();
    res.json(await req.queueStore.change(state => previewMembershipImport(state, req.user, req.body, clock(), accounts)));
  });
  api.post('/admissions/import/confirm', async (req, res) => {
    const accounts = await req.accountAuth.accounts();
    res.json(await req.queueStore.change(state => confirmMembershipImport(state, req.user, req.body, clock(), accounts)));
  });
  api.get('/admissions/scheduling', async (req, res) => {
    res.json(schedulingOverview(await req.queueStore.read(), req.user, clock(), req.query.day));
  });
  api.get('/admissions/attendance.xlsx', async (req, res) => {
    const report = await attendanceWorkbook(await req.queueStore.read(), req.user, req.query, clock());
    res.attachment('miu-admissions-attendance.xlsx').send(Buffer.from(report));
  });
  const schedulingActions = {
    batches: saveBatch, tasks: createTask, 'tasks/update': updateTask, schedules: saveDailyTasks, coverage: grantCoverage,
    'attendance/self': markHere, 'attendance/here': markHere, 'attendance/mark': markPresence, backups: saveBackup,
    'corrections/request': requestCorrection, 'corrections/review': reviewCorrection,
    announcements: postAnnouncement, events: saveEvent, 'events/attendance': recordEventDay,
  };
  for (const [path, action] of Object.entries(schedulingActions)) {
    api.post('/admissions/' + path, async (req, res) => {
      const { result, notices } = await req.queueStore.change(state => {
        const now = clock();
        const offset = admissionsData(state).notices?.length ?? 0;
        const before = path === 'schedules' ? admissionsData(state).schedules?.find(item => item.teamId === req.body.teamId &&
          item.seasonId === req.body.seasonId && item.day === req.body.day) : null;
        const result = action(state, req.user, req.body, now);
        const data = admissionsData(state);
        const emailById = new Map(data.memberships.map(member => [member.id, member.email]));
        if (path === 'schedules' && req.body.publish) {
          const old = new Map((before?.published ?? []).map(item => [item.memberId, item.taskId]));
          const fresh = new Map(result.published.map(item => [item.memberId, item.taskId]));
          const changed = [...new Set([...old.keys(), ...fresh.keys()])].filter(id => old.get(id) !== fresh.get(id));
          queueAdmissionsNotice(state, now, { key: 'schedule:' + result.id + ':' + result.revision, emails: changed.map(id => emailById.get(id)).filter(Boolean),
            title: 'Admissions tasks updated', message: 'Open your team schedule for ' + result.day + '.' });
        } else if (path === 'batches') {
          const emails = [...new Set([...result.members, ...result.exceptions.map(item => item.memberId)].map(id => emailById.get(id)).filter(Boolean))];
          queueAdmissionsNotice(state, now, { key: 'batch:' + result.id + ':' + result.revision, emails,
            title: 'Admissions batch updated', message: result.name + ' · ' + result.start + ' to ' + result.end });
        } else if (path === 'backups' && result.active) {
          queueAdmissionsNotice(state, now, { key: 'backup:' + result.id, emails: [emailById.get(result.memberId)].filter(Boolean),
            title: 'You are the team backup',
            message: result.start + ' to ' + result.end + ': assign daily tasks, give cover, mark attendance and handle file requests.' });
        } else if (path === 'corrections/review') {
          queueAdmissionsNotice(state, now, { key: 'correction:' + result.id, emails: [result.email],
            title: 'Attendance correction reviewed', message: result.day + ' · ' + result.status });
        }
        return { result, notices: (data.notices ?? []).slice(offset) };
      });
      await deliverNotices(req, notices);
      res.json(result);
    });
  }
  api.get('/admissions/communications', async (req, res) => {
    res.json(communicationsOverview(await req.queueStore.read(), req.user, clock()));
  });
  api.get('/admissions/notices', async (req, res) => {
    res.json(userNotices(await req.queueStore.read(), req.user));
  });
  api.post('/admissions/notices/read', async (req, res) => {
    res.json(await req.queueStore.change(state => markNoticesRead(state, req.user)));
  });
}
