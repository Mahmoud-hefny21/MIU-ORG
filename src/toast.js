const listeners = new Set();
let nextId = 1;

export function showSavedToast(options = {}) {
  const toast = {
    id: nextId++,
    title: options.title || 'Saved',
    variant: options.variant || 'ok',
    actionLabel: options.actionLabel || (options.href || options.onAction ? 'View' : ''),
    href: options.href || '',
    onAction: typeof options.onAction === 'function' ? options.onAction : null,
    undoLabel: options.undoLabel || (typeof options.onUndo === 'function' ? 'Undo' : ''),
    onUndo: typeof options.onUndo === 'function' ? options.onUndo : null,
  };
  for (const listener of listeners) listener(toast);
  return toast.id;
}

export function subscribeSavedToasts(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const silentWritePaths = [
  '/session/login',
  '/session/logout',
  '/session/register',
  '/session/verify',
  '/operations/lookup',
  '/admissions/import/preview',
  '/push',
];

export function describeSavedMutation(path, method, body, result) {
  if (!method || method === 'GET') return null;
  const clean = String(path || '').split('?')[0];
  if (silentWritePaths.some(prefix => clean === prefix || clean.startsWith(prefix + '/'))) return null;

  if (clean === '/tickets' && result?.id) {
    return { title: 'Reservation confirmed', actionLabel: 'View', href: '/tickets/' + result.id };
  }
  if (/^\/tickets\/[^/]+\/cancel$/.test(clean)) {
    return null;
  }
  if (/^\/tickets\/[^/]+\/restore$/.test(clean)) {
    return { title: 'Reservation restored' };
  }
  if (clean === '/admissions/teams') {
    return { title: 'Team saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/seasons') {
    return { title: 'Season saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/memberships') {
    return { title: 'Membership saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/import/confirm') {
    return { title: 'Import saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/schedules') {
    return { title: body?.publish ? 'Tasks published & saved' : 'Draft saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/batches') {
    return { title: 'Batch saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/tasks') {
    return { title: 'Task saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/attendance/self') {
    return { title: 'Attendance saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/corrections/request') {
    return { title: 'Correction request saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/corrections/review') {
    return { title: 'Review saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/coverage') {
    return { title: 'Coverage saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/events') {
    return { title: body?.published ? 'Event published & saved' : 'Event saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/events/attendance') {
    return { title: 'Event attendance saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/announcements') {
    return { title: 'Announcement saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/notices/read') {
    return { title: 'Marked as read' };
  }
  if (clean.startsWith('/admissions/configuration/services/')) {
    return { title: 'Service settings saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/configuration/numbering') {
    return { title: 'Room numbering saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/configuration/operational-day') {
    return { title: 'Reset time saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/configuration/staff-rooms') {
    return { title: 'Room access saved', actionLabel: 'View saved' };
  }
  if (clean === '/admissions/attendance/here') {
    return { title: "You're checked in for today" };
  }
  if (clean === '/admissions/attendance/mark') {
    return { title: 'Attendance updated' };
  }
  if (clean === '/admissions/tasks/update') {
    return { title: 'Task tool saved' };
  }
  if (clean === '/profile/details') {
    return { title: 'Your details are saved' };
  }
  if (clean === '/admissions/backups') {
    return { title: 'Backup saved' };
  }
  if (clean === '/operations/check-in') {
    return { title: 'Check-in saved' };
  }
  if (clean === '/operations/walk-ins') {
    return { title: 'Walk-in saved', actionLabel: 'View saved' };
  }
  if (clean.startsWith('/operations/transfers/')) {
    return { title: 'Transfer saved' };
  }
  if (clean.startsWith('/operations/files/')) {
    return { title: 'File status saved' };
  }
  if (clean.startsWith('/operations/handoff/')) {
    return { title: 'Handoff saved' };
  }
  if (clean.endsWith('/settings')) {
    return { title: 'Queue settings saved' };
  }
  if (clean.endsWith('/duty')) {
    return { title: body?.active ? 'Shift started & saved' : 'Shift ended & saved' };
  }
  if (clean.startsWith('/operations/queues/')) {
    return { title: 'Queue updated & saved' };
  }
  if (clean.startsWith('/admin/accounts')) {
    return { title: 'Account saved', actionLabel: 'View saved' };
  }
  return { title: 'Saved' };
}
