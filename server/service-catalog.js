import { requireCondition } from './validation.js';
import { facultyName } from '../src/miu-id.js';

export const services = {
  registrar: { name: 'Registrar', role: 'applicant', prefix: 'R', description: 'Complete your registration and submit your documents.', location: 'Registrar Office' },
  finance: { name: 'Tuition Payment', role: 'applicant', prefix: 'F', description: 'Reserve a visit to the Finance Office for tuition payment.', location: 'Finance Office' },
  placement: { name: 'Placement Test', role: 'applicant', prefix: 'T', mode: 'online', location: 'Placement Test Hall',
    description: 'Your admission test booking, made in the admission portal.',
    instructions: 'Arrive 30 minutes before your test. Bring your national ID or passport, and show your QR to the usher at the entrance.' },
  advising: { name: 'Academic Advising', role: 'student', prefix: 'A', description: 'Attend your advising visit with your parent or guardian.', location: 'Academic Advising' },
};

export const rooms = { American: 'Room 007', British: 'Room 007', IG: 'Room 007', 'Egyptian Thanaweya Amma': 'Room OOB' };
export const defaultSettings = { start: '08:30', end: '15:00', capacity: 8 };
export const staffServiceByRole = { registrar: 'registrar', finance_staff: 'finance', advising_staff: 'advising' };

export function canStaffServe(role, key, service) {
  return service?.staffRole ? service.staffRole === role : staffServiceByRole[role] === key;
}

export function serviceCatalog(state) {
  return { ...services, ...state.serviceCatalog };
}

export function getService(state, id) {
  const catalog = serviceCatalog(state);
  return Object.hasOwn(catalog, id) ? catalog[id] : null;
}

// Test bookings come from the admission portal, never from this site.
export const placementService = 'placement';

// The placement test is never listed as a service: applicants reach it from their ticket. Applicants sent by the
// admission portal get the other services once MIU accepts them.
// Everyone else keeps their usual services.
export function serviceOpenTo(state, user, id) {
  const applicant = state.portalApplicants?.[user.id];
  return id !== placementService && (!applicant || applicant.decision === 'accepted');
}

export function serviceRoom(service, input) {
  const rules = service.routing ?? [];
  const normalized = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
  const match = rules.find(rule => (!rule.faculty || normalized(facultyName(rule.faculty)) === normalized(facultyName(input.faculty))) &&
    (!rule.major || rule.major.toLowerCase() === normalized(input.major)));
  const educationRoom = Object.hasOwn(rooms, input.education) ? rooms[input.education] : null;
  return match?.room ?? (service.educationRouting ? educationRoom : null) ?? service.location;
}

export function canBookPhysical(service) {
  return service && !['online', 'unavailable'].includes(service.mode);
}

export function serviceRooms(key, service) {
  return [...new Set([service.location, ...(service.rooms ?? []), ...(service.routing ?? []).map(rule => rule.room),
    ...(key === 'registrar' ? Object.values(rooms) : [])])];
}

export function saveService(state, key, input) {
  requireCondition(typeof key === 'string' && /^[a-z][a-z0-9_-]{1,35}$/.test(key) && !Object.hasOwn(Object.prototype, key),
    'Enter a valid service identifier.');
  const previous = getService(state, key);
  const { role, mode } = input;
  requireCondition(['applicant', 'student'].includes(role) && ['physical', 'online', 'both', 'unavailable'].includes(mode), 'Choose a valid service audience and availability.');
  function field(name, limit, required = false) {
    const text = input[name] ?? '';
    requireCondition(typeof text === 'string' && text.trim().length <= limit && (!required || text.trim()), 'Enter valid service details.');
    return text.trim();
  }
  const name = field('name', 100, true);
  const prefix = field('prefix', 8, true).toUpperCase();
  requireCondition(/^[A-Z][A-Z0-9]*$/.test(prefix), 'Enter an alphanumeric queue prefix beginning with a letter.');
  requireCondition(!Object.entries(serviceCatalog(state)).some(([id, service]) => id !== key && service.prefix === prefix), 'Queue prefix is already in use.', 409);
  const location = field('location', 100, true);
  const staffRole = input.staffRole || previous?.staffRole || null;
  requireCondition(staffRole === null || ['registrar', 'advising_staff', 'finance_staff'].includes(staffRole), 'Choose the staff role responsible for this service.');
  const onlineUrl = field('onlineUrl', 500);
  if (onlineUrl) {
    const url = URL.parse(onlineUrl);
    requireCondition(url?.protocol === 'https:' && !url.username && !url.password, 'Enter an official HTTPS URL.');
  }
  // Extra rooms where the same service is also served (each room keeps its own queue and numbers).
  const extraRooms = input.rooms ?? previous?.rooms ?? [];
  requireCondition(Array.isArray(extraRooms) && extraRooms.length <= 30 && extraRooms.every(room =>
    typeof room === 'string' && room.trim().length > 0 && room.trim().length <= 100), 'Enter valid room names.');
  const routing = input.routing ?? previous?.routing ?? [];
  requireCondition(Array.isArray(routing) && routing.length <= 50 && routing.every(rule =>
    rule && typeof rule.room === 'string' && rule.room.trim().length > 0 && rule.room.length <= 100 &&
    [rule.faculty, rule.major].every(value => value === undefined || typeof value === 'string' && value.length <= 100) &&
    (rule.faculty?.trim() || rule.major?.trim())), 'Enter valid faculty or major routing rules.');
  const service = { name, prefix, role, mode, location, rooms: [...new Set(extraRooms.map(room => room.trim()))].filter(room => room !== location), onlineUrl, routing: routing.map(rule => ({
    room: rule.room.trim(), faculty: facultyName(rule.faculty ?? ''), major: rule.major?.trim() ?? '',
  })), description: field('description', 400), instructions: field('instructions', 1500), code: field('code', 8).toUpperCase(),
  fileRequirement: field('fileRequirement', 120), educationRouting: key === 'registrar',
  waitForFile: input.waitForFile === true, staffRole };
  (state.serviceCatalog ??= {})[key] = service;
  state.settings[key] ??= { ...defaultSettings };
  return service;
}
