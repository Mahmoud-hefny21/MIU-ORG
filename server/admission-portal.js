import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { validDay } from './admissions-membership.js';
import { saveCustomerProfile } from './customer-profile.js';
import { renumberTicket, uniqueToken } from './queue.js';
import { allocateQueueNumber } from './queue-numbering.js';
import { getService, placementService } from './service-catalog.js';
import { requireCondition } from './validation.js';
import { facultyName } from '../src/miu-id.js';

// shortcut: the field names below are ours, change them once MIU documents what its portal sends.
const linkAge = 2 * 60_000;
const digest = token => createHash('sha256').update(token).digest('hex');

function text(value, label, limit) {
  requireCondition(typeof value === 'string' && value.trim() && value.trim().length <= limit, 'Provide a valid ' + label + '.');
  return value.trim();
}

function reference(value, label) {
  requireCondition(typeof value === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(value), 'Provide a valid ' + label + '.');
  return value;
}

const findBooking = (state, bookingNumber) => state.tickets.find(ticket => ticket.test?.bookingNumber === bookingNumber);

function confirmBooking(state, account, bookingNumber, input, clock) {
  const { applicantNumber, name, faculty, testType, day, start, room } = input;
  (state.portalApplicants ??= {})[account.id] ??= { applicantNumber, decision: 'pending' };
  const existing = findBooking(state, bookingNumber);
  requireCondition(!existing || existing.accountId === account.id, 'This booking belongs to another applicant.', 409);
  const test = { bookingNumber, applicantNumber, type: testType };
  const [firstName, ...others] = name.split(/\s+/);
  const visit = { firstName, secondName: others.join(' '), faculty: facultyName(faculty), purpose: testType };
  if (existing) {
    const sameSlot = existing.day === day && existing.start === start && existing.room === room;
    const changeable = ['booked', 'cancelled'].includes(existing.status);
    if (sameSlot && !changeable) return existing;
    requireCondition(changeable, 'This applicant has already checked in for the test.', 409);
    requireCondition(sameSlot && existing.status === 'booked' || day >= clock.day, 'The test date has passed.');
    if (existing.day !== day || existing.room !== room) renumberTicket(state, existing, { day, room });
    Object.assign(existing, { name, start, end: start, test, status: 'booked', visit });
    delete existing.cancelledAt;
    return existing;
  }
  requireCondition(day >= clock.day, 'The test date has passed.');
  if (!state.profiles?.[account.id]) saveCustomerProfile(state, account, { faculty });
  const service = getService(state, placementService);
  const ticket = {
    id: randomUUID(), token: uniqueToken(state), accountId: account.id, createdAt: Date.now(), name, service: placementService,
    ...allocateQueueNumber(state, placementService, service, room, day), day, start, end: start, room, test,
    visit, priorityOrder: state.tickets.length + 1, education: null, status: 'booked', handoff: null,
  };
  state.tickets.push(ticket);
  return ticket;
}

// Server-to-server calls from the admission portal, authorized by a shared key instead of a session.
export function mountAdmissionPortal(api, { store, auth, key, siteUrl, queueClock }) {
  const secret = key?.trim();
  if (!secret) return;
  if (secret.length < 32) throw new Error('ADMISSION_PORTAL_KEY must have at least 32 characters.');
  const expected = Buffer.from('Bearer ' + secret);
  const portal = express.Router();
  portal.use((req, res, next) => {
    const received = Buffer.from(req.get('authorization') || '');
    requireCondition(received.length === expected.length && timingSafeEqual(received, expected), 'Access denied.', 401);
    requireCondition(req.is('application/json') && req.body && !Array.isArray(req.body), 'Provide a JSON object.');
    next();
  });
  portal.put('/bookings/:bookingNumber', async (req, res) => {
    const { body } = req;
    const bookingNumber = reference(req.params.bookingNumber, 'booking number');
    const applicantNumber = reference(body.applicantNumber, 'applicant number');
    requireCondition(['confirmed', 'cancelled'].includes(body.status), 'Booking status must be confirmed or cancelled.');
    if (body.status === 'cancelled') {
      await store.change(state => {
        const ticket = findBooking(state, bookingNumber);
        requireCondition(ticket?.test.applicantNumber === applicantNumber, 'Booking not found.', 404);
        if (ticket.status === 'cancelled') return;
        requireCondition(ticket.status === 'booked', 'This applicant has already checked in for the test.', 409);
        Object.assign(ticket, { status: 'cancelled', cancelledAt: Date.now() });
      });
      return res.json({ bookingNumber, status: 'cancelled' });
    }
    const booking = { applicantNumber, name: text(body.name, 'name', 120), testType: text(body.testType, 'test type', 100),
      room: text(body.room, 'room', 100), faculty: body.faculty ? text(body.faculty, 'faculty', 100) : '', day: body.date, start: body.time };
    requireCondition(validDay(booking.day) && /^([01]\d|2[0-3]):[0-5]\d$/.test(booking.start),
      'Provide the test date as YYYY-MM-DD and the time as HH:MM.');
    const account = await auth.portalAccount(applicantNumber, booking.name);
    const ticket = await store.change(state => confirmBooking(state, account, bookingNumber, booking, queueClock()));
    res.json({ bookingNumber, status: 'confirmed', ticket: ticket.label });
  });
  portal.put('/applicants/:applicantNumber/decision', async (req, res) => {
    const { decision } = req.body;
    // documents_pending: accepted, but the documents are not submitted in the portal yet, so visits stay closed.
    requireCondition(['pending', 'documents_pending', 'accepted', 'rejected'].includes(decision),
      'Decision must be pending, documents_pending, accepted or rejected.');
    await store.change(state => {
      const record = Object.values(state.portalApplicants ?? {}).find(item => item.applicantNumber === req.params.applicantNumber);
      requireCondition(record, 'Applicant not found.', 404);
      record.decision = decision;
    });
    res.json({ applicantNumber: req.params.applicantNumber, decision });
  });
  portal.post('/sign-in-links', async (req, res) => {
    const bookingNumber = reference(req.body.bookingNumber, 'booking number');
    const { page = 'ticket' } = req.body;
    requireCondition(['ticket', 'visit'].includes(page), 'Page must be ticket or visit.');
    const token = randomBytes(32).toString('hex');
    await store.change(state => {
      const ticket = findBooking(state, bookingNumber);
      requireCondition(ticket, 'Booking not found.', 404);
      requireCondition(page === 'ticket' || state.portalApplicants[ticket.accountId].decision === 'accepted',
        'Campus visits open after acceptance, once the documents are submitted.', 409);
      const now = Date.now();
      state.portalLinks = [...(state.portalLinks ?? []).filter(link => link.expiresAt > now),
        { hash: digest(token), accountId: ticket.accountId, path: page === 'visit' ? '/services/registrar/book' : '/tickets/' + ticket.id, expiresAt: now + linkAge }];
    });
    // The token sits after # so it never reaches server logs, and link previews cannot use it up.
    res.status(201).json({ url: siteUrl + '/sign-in/portal#' + token, expiresInSeconds: linkAge / 1000 });
  });
  api.use('/portal', portal);
}

// Uses up a sign-in link; the same link never works twice.
export async function redeemPortalLink(store, token) {
  requireCondition(typeof token === 'string' && /^[a-f0-9]{64}$/.test(token), 'This link is not valid. Open it again from the admission portal.', 401);
  const link = await store.change(state => {
    const found = state.portalLinks?.find(item => item.hash === digest(token));
    if (found) state.portalLinks = state.portalLinks.filter(item => item !== found);
    return found ?? null;
  });
  requireCondition(link && link.expiresAt > Date.now(), 'This link has expired or was already used. Open it again from the admission portal.', 401);
  return link;
}
