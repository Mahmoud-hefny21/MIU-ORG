import { facultyName, isMiuId, miuIdFromLogin, normalizeMiuId } from '../src/miu-id.js';
import { requireCondition } from './validation.js';
import { rooms } from './service-catalog.js';

// Details a student or applicant fills once and reuses on every booking. The login
// (Mahmoud2406700@miuegypt.edu.eg -> 2024/06700) only fills the blanks; the person can change anything.
const limits = { firstName: 80, secondName: 80, studentId: 30, faculty: 100, major: 100 };

export function customerProfile(state, user) {
  const saved = state.profiles?.[user.id] ?? {};
  const login = miuIdFromLogin(user);
  const names = (user.display_name ?? user.name ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    firstName: saved.firstName || login?.firstName || names[0] || '',
    secondName: saved.secondName ?? names.slice(1).join(' '),
    studentId: normalizeMiuId(saved.studentId) || login?.miuId || '',
    faculty: saved.faculty ?? '',
    major: saved.major ?? '',
    education: Object.hasOwn(rooms, saved.education ?? '') ? saved.education : '',
    idFromLogin: Boolean(login),
    // New applicants have no MIU ID yet.
    idRequired: !state.portalApplicants?.[user.id],
    saved: Boolean(state.profiles?.[user.id]),
  };
}

// Cleans the typed details; anything left out keeps the saved value.
export function profileDetails(state, user, input = {}) {
  requireCondition(input && typeof input === 'object' && !Array.isArray(input), 'Provide your details.');
  const current = customerProfile(state, user);
  const details = {};
  for (const [key, max] of Object.entries(limits)) {
    const value = input[key];
    if (value === undefined || value === null) { details[key] = current[key]; continue; }
    requireCondition(typeof value === 'string' && value.trim().length <= max, 'Enter valid details.');
    details[key] = value.trim();
  }
  details.studentId = normalizeMiuId(details.studentId);
  requireCondition(!details.studentId || isMiuId(details.studentId), 'Enter your MIU ID as year/ID, for example 2024/06700.');
  details.faculty = facultyName(details.faculty);
  details.education = typeof input.education === 'string' && Object.hasOwn(rooms, input.education) ? input.education : current.education;
  return details;
}

export function saveCustomerProfile(state, user, input) {
  const details = profileDetails(state, user, input);
  state.profiles ??= {};
  state.profiles[user.id] = { ...details, updatedAt: Date.now() };
  return customerProfile(state, user);
}
