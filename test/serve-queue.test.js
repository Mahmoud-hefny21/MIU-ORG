import test from 'node:test';
import assert from 'node:assert/strict';
import { callNext, changeQueuePosition, initialState, queueStatus, setStaffDuty, setStaffPause, transferCurrent } from '../server/queue.js';
import { allocateQueueNumber, normalizeRoomNumbering } from '../server/queue-numbering.js';
import { getService } from '../server/service-catalog.js';

const clock = { day: '2026-07-12', minute: 9 * 60 };
const room = 'Room 007';
function fixture(count = 3) {
  const state = initialState();
  state.tickets = Array.from({ length: count }, (_, index) => ({
    id: 't' + index, label: 'R00' + index, service: 'registrar', day: clock.day, room, status: 'checked_in',
    priorityOrder: index + 1, checkedInAt: 1000 + index, name: 'Student ' + index,
  }));
  const a = { id: 'a', display_name: 'Staff A' };
  const b = { id: 'b', display_name: 'Staff B' };
  setStaffDuty(state, 'registrar', a, true, 1, room, clock.day);
  setStaffDuty(state, 'registrar', b, true, 2, room, clock.day);
  return { state, a, b };
}
const byId = (state, id) => state.tickets.find(ticket => ticket.id === id);
const act = (state, id, action, staff) => changeQueuePosition(state, 'registrar', id, action, staff.id, clock, room);

test('shared queue: two staff never get the same student and a stale request is refused', () => {
  const { state, a, b } = fixture();
  const first = callNext(state, 'registrar', null, clock, 10, { staffId: a.id, room });
  const second = callNext(state, 'registrar', null, clock, 11, { staffId: b.id, room });
  assert.deepEqual([first.id, second.id], ['t0', 't1']);
  assert.throws(() => callNext(state, 'registrar', null, clock, 12, { staffId: a.id, room }), { status: 409 });
  const next = callNext(state, 'registrar', 't0', clock, 13, { staffId: a.id, room });
  assert.equal(byId(state, 't0').status, 'completed');
  assert.equal(next.id, 't2');
});

test('control panel actions follow the ticket state and refuse repeats', () => {
  const { state, a, b } = fixture();
  callNext(state, 'registrar', null, clock, 10, { staffId: a.id, room });
  act(state, 't0', 'start', a);
  assert.ok(byId(state, 't0').startedAt);
  assert.throws(() => act(state, 't0', 'start', a), { status: 409 });
  assert.throws(() => act(state, 't0', 'start', b), { status: 409 });
  const notice = byId(state, 't0').callNoticeId;
  act(state, 't0', 'recall', a);
  assert.notEqual(byId(state, 't0').callNoticeId, notice);
  act(state, 't0', 'hold', a);
  assert.equal(byId(state, 't0').status, 'skipped');
  assert.equal(byId(state, 't0').startedAt, undefined);
  act(state, 't1', 'call', a);
  assert.equal(byId(state, 't1').staffId, 'a');
  assert.throws(() => act(state, 't2', 'call', a), { status: 409 });
  act(state, 't1', 'noshow', a);
  assert.equal(byId(state, 't1').status, 'no_show');
  assert.equal(byId(state, 't1').finishedAt, undefined, 'a no-show must not count as a served student');
  assert.throws(() => act(state, 't1', 'noshow', a), { status: 409 });
  act(state, 't0', 'resume', a);
  assert.equal(byId(state, 't0').status, 'checked_in');
  assert.equal(callNext(state, 'registrar', null, clock, 20, { staffId: b.id, room }).id, 't0');
});

test('a break keeps the session but stops counting the staff member', () => {
  const { state, a } = fixture();
  assert.equal(queueStatus(state, 'registrar', clock.day, null, room).staffWorking, 2);
  callNext(state, 'registrar', null, clock, 10, { staffId: a.id, room });
  assert.throws(() => setStaffPause(state, 'registrar', a, true, clock.day), { status: 409 });
  act(state, 't0', 'complete', a);
  setStaffPause(state, 'registrar', a, true, clock.day);
  assert.equal(queueStatus(state, 'registrar', clock.day, null, room).staffWorking, 1);
  setStaffPause(state, 'registrar', a, false, clock.day);
  assert.equal(queueStatus(state, 'registrar', clock.day, null, room).staffWorking, 2);
});

test('staff transfer their current student to another room with a new room number', () => {
  const { state, a, b } = fixture();
  callNext(state, 'registrar', null, clock, 10, { staffId: a.id, room });
  assert.throws(() => transferCurrent(state, 'registrar', 't0', b.id, { service: 'registrar', room: 'Room OOB' }, clock, room), { status: 409 });
  const moved = transferCurrent(state, 'registrar', 't0', a.id, { service: 'registrar', room: 'Room OOB' }, clock, room);
  assert.equal(moved.id, 't0');
  assert.equal(moved.room, 'Room OOB');
  assert.equal(moved.status, 'checked_in');
  assert.equal(moved.staffId, undefined);
});

test('room numbering supports 4-digit room labels such as 5066-0001', () => {
  const state = initialState();
  state.roomNumbering = { [room]: normalizeRoomNumbering(state, room, { first: 1, last: 2, prefix: '5066-', digits: 4, reset: 'daily' }) };
  const service = getService(state, 'registrar');
  const one = allocateQueueNumber(state, 'registrar', service, room, clock.day);
  assert.equal(one.label, '5066-0001');
  state.tickets.push({ ...one, room, day: clock.day });
  assert.equal(allocateQueueNumber(state, 'registrar', service, room, clock.day).label, '5066-0002');
  state.tickets.push({ ...allocateQueueNumber(state, 'registrar', service, room, clock.day), room, day: clock.day });
  assert.throws(() => allocateQueueNumber(state, 'registrar', service, room, clock.day), { status: 409 });
  assert.equal(allocateQueueNumber(state, 'registrar', service, room, '2026-07-13').label, '5066-0001');
});
