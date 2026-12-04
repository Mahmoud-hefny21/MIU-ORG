import { requireCondition } from './validation.js';

export function normalizeRoomNumbering(state, room, input) {
  requireCondition(typeof room === 'string' && room.trim() === room && room.length > 0 && room.length <= 100,
    'Choose a valid room.');
  const { first, last, reset, seasonId = null } = input;
  const prefix = input.prefix ?? '';
  requireCondition(Number.isInteger(first) && Number.isInteger(last) && first >= 1 && first <= last && last <= 999999 &&
    typeof prefix === 'string' && /^[A-Z0-9]{0,12}$/i.test(prefix) &&
    ['daily', 'yearly', 'season', 'never'].includes(reset), 'Enter a valid range, prefix and reset rule.');
  requireCondition(reset !== 'season' || state.admissions?.seasons.some(season => season.id === seasonId), 'Select a season for this reset rule.');
  const normalized = { first, last, prefix: prefix.toUpperCase(), reset, seasonId: reset === 'season' ? seasonId : null };
  requireCondition(!Object.entries(state.roomNumbering ?? {}).some(([other, configuration]) => other !== room &&
    configuration.prefix === normalized.prefix && first <= configuration.last && last >= configuration.first),
  'This range overlaps another room with the same display prefix.', 409);
  return normalized;
}

function priorAllocations(state) {
  return state.tickets.flatMap(ticket => [...(ticket.numberHistory ?? []), ticket]);
}

export function allocateQueueNumber(state, serviceKey, service, room, day) {
  const configuration = Object.hasOwn(state.roomNumbering ?? {}, room) ? state.roomNumbering[room] : null;
  const allocations = priorAllocations(state);
  const usedLabels = new Set(allocations.filter(entry => entry.day === day && entry.label).map(entry => entry.label.toLowerCase()));
  if (!configuration) {
    const legacy = allocations.filter(entry => !entry.numberScope && entry.service === serviceKey && entry.day === day);
    let number = legacy.reduce((max, entry) => Math.max(max, entry.number), 0);
    let label;
    do { label = service.prefix + String(++number).padStart(3, '0'); }
    while (usedLabels.has(label.toLowerCase()));
    return { number, label, numberScope: null };
  }
  const { first, last, prefix, reset, seasonId } = configuration;
  const season = state.admissions?.seasons.find(item => item.id === seasonId);
  requireCondition(reset !== 'season' || season && day >= season.start && day <= season.end,
    'This room does not have a numbering rule for the requested date.', 409);
  const inPeriod = entry => reset === 'daily' ? entry.day === day : reset === 'yearly' ? entry.day.slice(0, 4) === day.slice(0, 4) :
    reset === 'season' ? entry.day >= season.start && entry.day <= season.end : true;
  const used = new Set(allocations.filter(entry => entry.room === room && inPeriod(entry)).map(entry => entry.number));
  for (let number = first; number <= last; number++) {
    const label = prefix + number;
    if (!used.has(number) && !usedLabels.has(label.toLowerCase())) return { number, label, numberScope: room };
  }
  requireCondition(false, 'The destination room has no queue numbers left for this period.', 409);
}
