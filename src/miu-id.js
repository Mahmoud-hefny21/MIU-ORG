// Shared by the server and the browser: MIU IDs and the official faculty names.

// An MIU login is the first name, the 2-digit entry year and the 5-digit ID,
// e.g. Mahmoud2406700@miuegypt.edu.eg or the username Mahmoud2406700 -> 2024/06700.
const loginPattern = /^([a-z][a-z._-]*?)(\d{2})(\d{5})$/i;

export const miuIdExample = '2024/06700';

// Returns the ID as YYYY/NNNNN when it can be read that way, the trimmed text otherwise, '' when empty.
// Any separator works: 2024/06700, 2024.06700, 2024-6700, 24 06700, 202406700 and 2406700 all give 2024/06700.
export function normalizeMiuId(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const text = String(value).trim();
  const parts = text.split(/\D+/).filter(Boolean);
  const year = part => part.length === 2 ? '20' + part : part;
  if (parts.length === 2 && /^(\d{2}|\d{4})$/.test(parts[0]) && parts[1].length >= 4 && parts[1].length <= 5) {
    return year(parts[0]) + '/' + parts[1].padStart(5, '0');
  }
  const digits = parts.join('');
  if (parts.length && /^\d{9}$/.test(digits)) return digits.slice(0, 4) + '/' + digits.slice(4);
  if (parts.length && /^\d{7}$/.test(digits)) return '20' + digits.slice(0, 2) + '/' + digits.slice(2);
  return text;
}

export const isMiuId = value => /^\d{4}\/\d{5}$/.test(normalizeMiuId(value));
export const sameMiuId = (a, b) => Boolean(normalizeMiuId(a)) && normalizeMiuId(a) === normalizeMiuId(b);
export const formatMiuId = value => normalizeMiuId(value) || '';

// Reads the first name and MIU ID out of an MIU email or a username; null when the login does not follow the pattern.
export function miuIdFromLogin({ email, username } = {}) {
  const local = (typeof email === 'string' && email.includes('@') ? email.split('@')[0] : username) ?? '';
  const match = loginPattern.exec(String(local).trim());
  if (!match) return null;
  const firstName = match[1].replace(/[._-]+/g, ' ').trim();
  return {
    miuId: '20' + match[2] + '/' + match[3],
    firstName: firstName ? firstName[0].toUpperCase() + firstName.slice(1).toLowerCase() : '',
  };
}

export const faculties = [
  { name: 'Applied Linguistics (Al-Alsun)', code: 'ALS' },
  { name: 'Architecture', code: 'ARC' },
  { name: 'Business Administration', code: 'BA' },
  { name: 'Business Administration - Business Intelligence', code: 'BI' },
  { name: 'Computer Engineering', code: 'CE' },
  { name: 'Computer Science', code: 'CS' },
  { name: 'Dentistry', code: 'DEN' },
  { name: 'Electronics & Communication Engineering', code: 'ECE' },
  { name: 'Mass Communication', code: 'MCM' },
  { name: 'Pharmacy (Pharm D)', code: 'PH' },
  { name: 'Pharmacy (Pharm D - Clinical Pharmacy)', code: 'PH-CL' },
  { name: 'Visual Communication Design', code: 'VCD' },
];

const facultyKey = value => String(value ?? '').trim().toLowerCase();
const facultyAliases = new Map(faculties.flatMap(item => [[facultyKey(item.name), item.name], [facultyKey(item.code), item.name]])
  .concat([['pharmacy', 'Pharmacy (Pharm D)'], ['al-alsun', 'Applied Linguistics (Al-Alsun)'], ['alsun', 'Applied Linguistics (Al-Alsun)']]));

// The official faculty name for a name, a code or a common short form; the trimmed text when it is not a known faculty.
export function facultyName(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return facultyAliases.get(facultyKey(text)) ?? text;
}
// The short code staff and ushers see (CS, PH, ...); the text itself when it is not a known faculty.
export function facultyCode(value) {
  const name = facultyName(value);
  return faculties.find(item => item.name === name)?.code ?? name;
}
