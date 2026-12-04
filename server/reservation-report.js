import { rooms, services } from './queue.js';

const statusLabels = {
  booked: 'Booked',
  checked_in: 'Checked in',
  called: 'Called',
  completed: 'Completed',
  replaced: 'Replaced',
};

const accountTypeLabels = {
  applicant: 'Accepted Applicant',
  student: 'MIU Student',
  admin: 'Administrator',
  outside: 'Outside Usher',
  inside_007: 'Inside Usher · Room 007',
  inside_oob: 'Inside Usher · Room OOB',
  registrar: 'Registrar Staff',
  advising_staff: 'Academic Advising Staff',
  finance_staff: 'Finance Staff',
};

const handoffLabels = {
  received: 'Received',
  preparing: 'Preparing file',
  ready: 'Ready for Registrar',
};

const cairoTimeClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const STATUS_STYLES = {
  completed: { fill: 'FFE3F5E8', font: 'FF165C30' },
  called: { fill: 'FFFBEFF0', font: 'FF8E1B2C' },
  checked_in: { fill: 'FFEDF0F7', font: 'FF1B2340' },
  booked: { fill: 'FFFEF3C7', font: 'FF92400E' },
  replaced: { fill: 'FFF3F4F6', font: 'FF4B5563' },
};

const FONT_NAME = 'Calibri';
const BORDER_COLOR = 'FFE6D5D8';
const HEADER_FILL = 'FFA71D2D';
const ZEBRA_FILL = 'FFFDF6F5';
const BLUSH_FILL = 'FFFBEFF0';
const INK_COLOR = 'FF1B2340';
const MUTED_COLOR = 'FF4A5170';
const BRAND_COLOR = 'FF8E1B2C';

const cellBorder = {
  top: { style: 'thin', color: { argb: BORDER_COLOR } },
  left: { style: 'thin', color: { argb: BORDER_COLOR } },
  bottom: { style: 'thin', color: { argb: BORDER_COLOR } },
  right: { style: 'thin', color: { argb: BORDER_COLOR } },
};

const headerBorder = {
  top: { style: 'thin', color: { argb: 'FF7D1426' } },
  left: { style: 'thin', color: { argb: 'FF8E1B2C' } },
  bottom: { style: 'medium', color: { argb: 'FF6E1222' } },
  right: { style: 'thin', color: { argb: 'FF8E1B2C' } },
};

function excelDate(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? date : null;
}

function excelTime(time) {
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const [hours, minutes] = time.split(':').map(Number);
  return (hours * 60 + minutes) / 1440;
}

function cairoExcelTime(timestamp) {
  if (!Number.isFinite(timestamp)) return null;
  const parts = Object.fromEntries(cairoTimeClock.formatToParts(new Date(timestamp)).map(({ type, value }) => [type, value]));
  return (Number(parts.hour) * 60 + Number(parts.minute)) / 1440;
}

function serviceDuration({ status, calledAt, finishedAt }) {
  if (status !== 'completed' || !Number.isFinite(calledAt) || !Number.isFinite(finishedAt) || finishedAt < calledAt) return null;
  return (finishedAt - calledAt) / 86_400_000;
}

function formatDurationLabel(daysFraction) {
  if (!Number.isFinite(daysFraction) || daysFraction < 0) return '—';
  const totalSeconds = Math.round(daysFraction * 86_400);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function addTable(sheet, columns, rows, { alignments = [], colStyles = {}, highlightRows = new Set() } = {}) {
  const header = sheet.addRow(columns);
  header.height = 30;
  header.eachCell((cell, colNumber) => {
    const horizontal = alignments[colNumber - 1] || 'left';
    cell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal, indent: horizontal === 'left' ? 1 : 0, wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
    cell.border = headerBorder;
  });

  rows.forEach((values, index) => {
    const row = sheet.addRow(values);
    const lines = values.reduce((count, value, column) => {
      if (typeof value !== 'string') return count;
      const colWidth = Math.max(10, (sheet.getColumn(column + 1).width || 16) - 4);
      return Math.max(count, Math.ceil(value.length / colWidth));
    }, 1);
    row.height = Math.max(25, 22 + (lines - 1) * 16);

    const isHighlighted = highlightRows.has(index);
    const rowFill = isHighlighted ? BLUSH_FILL : index % 2 === 1 ? ZEBRA_FILL : 'FFFFFFFF';

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const horizontal = alignments[colNumber - 1] || 'left';
      const custom = colStyles[colNumber];
      cell.font = {
        name: FONT_NAME,
        size: 10.5,
        bold: isHighlighted || Boolean(custom?.bold),
        color: { argb: isHighlighted && colNumber === 2 ? BRAND_COLOR : custom?.color || INK_COLOR },
      };
      cell.alignment = { vertical: 'middle', horizontal, indent: horizontal === 'left' ? 1 : 0, wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowFill } };
      cell.border = cellBorder;
    });
  });
}

export function reportScopeForRole(role) {
  switch (role) {
    case 'admin':
      return { id: 'all', label: 'All services (Administrator)', filter: () => true, serviceKeys: Object.keys(services), showRooms: true };
    case 'registrar':
      return { id: 'registrar', label: 'Registrar', filter: t => t.service === 'registrar', serviceKeys: ['registrar'], showRooms: true };
    case 'finance_staff':
      return { id: 'finance', label: 'Tuition Payment', filter: t => t.service === 'finance', serviceKeys: ['finance'], showRooms: false };
    case 'advising_staff':
      return { id: 'advising', label: 'Academic Advising', filter: t => t.service === 'advising', serviceKeys: ['advising'], showRooms: false };
    case 'inside_007':
      return { id: 'room-007', label: 'Registrar · Room 007', filter: t => t.service === 'registrar' && t.room === 'Room 007', serviceKeys: ['registrar'], showRooms: true, roomFilter: 'Room 007' };
    case 'inside_oob':
      return { id: 'room-oob', label: 'Registrar · Room OOB', filter: t => t.service === 'registrar' && t.room === 'Room OOB', serviceKeys: ['registrar'], showRooms: true, roomFilter: 'Room OOB' };
    case 'outside':
      return {
        id: 'arrivals',
        label: 'Arrival Verification',
        filter: t => Boolean(t.checkedInAt) || ['checked_in', 'called', 'completed'].includes(t.status),
        serviceKeys: Object.keys(services),
        showRooms: true,
      };
    default:
      return null;
  }
}

export function parseReportPeriod(query = {}) {
  const from = typeof query.from === 'string' && query.from.trim() ? query.from.trim() : null;
  const to = typeof query.to === 'string' && query.to.trim() ? query.to.trim() : null;
  const validDay = value => Boolean(excelDate(value));
  if ((from && !validDay(from)) || (to && !validDay(to))) {
    throw Object.assign(new Error('Enter valid start and end dates (YYYY-MM-DD).'), { status: 400 });
  }
  if (from && to && from > to) {
    throw Object.assign(new Error('The start date must be on or before the end date.'), { status: 400 });
  }
  return { from, to };
}

export async function createReservationReport(tickets, reportDay, testMode = false, accounts = [], { from = null, to = null, scope = reportScopeForRole('admin') } = {}) {
  const accountById = new Map((accounts || []).map(account => [account.id, account]));
  const activeScope = scope || reportScopeForRole('admin');
  const hasCustomPeriod = Boolean(from || to);

  // Scope tickets to the caller's dashboard and selected date period (or default past reservations).
  const records = tickets
    .filter(ticket => activeScope.filter(ticket))
    .map(ticket => ({ ticket, day: excelDate(ticket.day) }))
    .filter(({ ticket, day }) => {
      if (hasCustomPeriod) {
        if (!day) return false;
        if (from && ticket.day < from) return false;
        if (to && ticket.day > to) return false;
        return true;
      }
      return ticket.status === 'completed' || ticket.status === 'replaced' || (day && ticket.day < reportDay);
    })
    .sort((a, b) => (b.day?.getTime() ?? 0) - (a.day?.getTime() ?? 0) ||
      (a.ticket.start || '').localeCompare(b.ticket.start || '') ||
      (a.ticket.label || '').localeCompare(b.ticket.label || ''));

  const totals = { completed: 0, booked: 0, checked_in: 0, called: 0, replaced: 0 };
  let lateAdmissions = 0;
  const durations = [];
  const allowedServices = activeScope.serviceKeys.map(key => services[key]?.name).filter(Boolean);
  const byService = new Map(allowedServices.map(name => [name, { total: 0, completed: 0, replaced: 0, durations: [] }]));
  const roomNames = [...new Set(Object.values(rooms))].filter(room => !activeScope.roomFilter || activeScope.roomFilter === room);
  const byRoom = new Map(roomNames.map(room => [room, { total: 0, completed: 0 }]));

  const reservationRows = records.map(({ ticket, day }) => {
    const service = services[ticket.service]?.name || 'Unknown service';
    const knownStatus = Object.hasOwn(totals, ticket.status);
    if (knownStatus) totals[ticket.status]++;
    if (ticket.admittedLate) lateAdmissions++;

    const duration = serviceDuration(ticket);
    if (duration !== null) durations.push(duration);

    const svc = byService.get(service) || { total: 0, completed: 0, replaced: 0, durations: [] };
    svc.total++;
    if (ticket.status === 'completed') svc.completed++;
    if (ticket.status === 'replaced') svc.replaced++;
    if (duration !== null) svc.durations.push(duration);
    byService.set(service, svc);

    if (ticket.service === 'registrar' && byRoom.has(ticket.room)) {
      const rm = byRoom.get(ticket.room);
      rm.total++;
      if (ticket.status === 'completed') rm.completed++;
    }

    const account = ticket.accountId ? accountById.get(ticket.accountId) : null;
    const roleKey = account?.role || services[ticket.service]?.role;
    const accountType = accountTypeLabels[roleKey] || '—';
    const contact = account?.email || account?.username || '—';

    return [
      day,
      excelTime(ticket.start),
      excelTime(ticket.end),
      ticket.label,
      service,
      ticket.name,
      ticket.room,
      ticket.education || '—',
      knownStatus ? statusLabels[ticket.status] : ticket.status,
      duration,
      accountType,
      contact,
      cairoExcelTime(ticket.checkedInAt),
      ticket.admittedLate ? 'Yes' : 'No',
      handoffLabels[ticket.handoff] || '—',
      ticket.note || '—',
    ];
  });

  const activeTotal = records.length - totals.replaced;
  const completionRate = activeTotal > 0 ? totals.completed / activeTotal : 0;
  const averageDuration = durations.length ? durations.reduce((sum, value) => sum + value, 0) / durations.length : null;

  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MIU Smart Queue';
  workbook.title = 'MIU Smart Queue — Past Reservations Report';
  workbook.created = new Date();

  const sheetOptions = {
    views: [{ state: 'frozen', ySplit: 1, showGridLines: true }],
    properties: { tabColor: { argb: HEADER_FILL } },
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  };

  // ── Summary Sheet ──────────────────────────────────────────────────
  const summary = workbook.addWorksheet('Summary', sheetOptions);
  summary.columns = [
    { width: 30 },
    { width: 28 },
    { width: 72 },
  ];

  const summaryRows = [
    ['Report date', excelDate(reportDay), 'Date in Egypt (Africa/Cairo) when this report was generated'],
    ['Period start', (from ? excelDate(from) : records.findLast(record => record.day)?.day) || '—', 'Earliest arrival date included in this report'],
    ['Period end', (to ? excelDate(to) : records.find(record => record.day)?.day) || '—', 'Latest arrival date included in this report'],
    ['Past reservations', records.length, hasCustomPeriod ? `Reservations matching the selected period for ${activeScope.label}` : 'Total reservations on earlier dates plus any completed or replaced today'],
    ['Completed', totals.completed, 'Service was completed'],
    ['Called', totals.called, 'Called to the service desk with no completion recorded'],
    ['Checked in', totals.checked_in, 'Arrival was verified with no call recorded'],
    ['Booked', totals.booked, 'Reservation was made with no check-in recorded'],
    ['Replaced', totals.replaced, 'Missed reservation replaced by a newer booking'],
    ['Late admissions', lateAdmissions, 'Late arrivals explicitly admitted by an authorized usher'],
    ['Completion rate', activeTotal > 0 ? completionRate : '—', 'Completed reservations as a percentage of non-replaced reservations'],
    ['Average service duration', averageDuration ?? '—', 'Average time from ticket call to service completion (hh:mm:ss)'],
    ['Dashboard scope', activeScope.label, 'Role-scoped data included in this report'],
    ['Data source', testMode ? 'Local test' : 'Live', 'Reservation data for the active session'],
    ['Service duration format', 'Hours:minutes:seconds', 'Time from ticket call until staff call the next ticket or complete service. Blank if unrecorded.'],
  ];

  addTable(summary, ['Metric', 'Value', 'Meaning'], summaryRows, {
    alignments: ['left', 'center', 'left'],
    colStyles: { 1: { bold: true }, 3: { color: MUTED_COLOR } },
    highlightRows: new Set([3]),
  });

  // Format date, percentage, and duration cells explicitly
  for (const rowIndex of [2, 3, 4]) {
    if (summary.getCell(rowIndex, 2).value instanceof Date) {
      summary.getCell(rowIndex, 2).numFmt = 'yyyy-mm-dd';
    }
  }
  if (activeTotal > 0) summary.getCell(12, 2).numFmt = '0.0%';
  if (averageDuration !== null) summary.getCell(13, 2).numFmt = '[h]:mm:ss';

  if (!records.length) {
    const emptyRow = summary.addRow(['No past reservations match the report.', '', '']);
    emptyRow.height = 26;
    summary.mergeCells(emptyRow.number, 1, emptyRow.number, 3);
    const cell = emptyRow.getCell(1);
    cell.font = { name: FONT_NAME, size: 10.5, italic: true, color: { argb: MUTED_COLOR } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ZEBRA_FILL } };
    cell.border = cellBorder;
  }

  summary.addRow([]).height = 14;

  // Service Breakdown Table
  const serviceRows = [...byService].map(([name, stats]) => {
    const nonReplaced = stats.total - stats.replaced;
    const rate = nonReplaced > 0 ? `${Math.round((stats.completed / nonReplaced) * 100)}% completed` : 'No active records';
    const avg = stats.durations.length
      ? ` · Avg ${formatDurationLabel(stats.durations.reduce((s, v) => s + v, 0) / stats.durations.length)}`
      : '';
    const breakdown = stats.total
      ? `${stats.completed} completed · ${stats.replaced} replaced · ${rate}${avg}`
      : 'No past reservations';
    return [name, stats.total, breakdown];
  });

  addTable(summary, ['Service', 'Reservations', 'Breakdown & Average Service Time'], serviceRows, {
    alignments: ['left', 'center', 'left'],
    colStyles: { 1: { bold: true }, 2: { bold: true, color: BRAND_COLOR }, 3: { color: MUTED_COLOR } },
  });

  if (activeScope.showRooms && byRoom.size > 0) {
    summary.addRow([]).height = 14;

    // Registrar Room Breakdown Table
    const roomRows = [...byRoom].map(([room, stats]) => [
      room,
      stats.total,
      stats.total ? `${stats.completed} completed out of ${stats.total} Registrar reservations` : 'No past Registrar reservations',
    ]);

    addTable(summary, ['Registrar Room', 'Reservations', 'Completion Summary'], roomRows, {
      alignments: ['left', 'center', 'left'],
      colStyles: { 1: { bold: true }, 2: { bold: true, color: BRAND_COLOR }, 3: { color: MUTED_COLOR } },
    });
  }

  // ── Reservations Detail Sheet ──────────────────────────────────────
  const detail = workbook.addWorksheet('Reservations', sheetOptions);
  detail.columns = [
    { width: 15, style: { numFmt: 'yyyy-mm-dd' } },
    { width: 11, style: { numFmt: 'hh:mm' } },
    { width: 11, style: { numFmt: 'hh:mm' } },
    { width: 13 },
    { width: 22 },
    { width: 30 },
    { width: 20 },
    { width: 26 },
    { width: 18 },
    { width: 20, style: { numFmt: '[h]:mm:ss' } },
    { width: 22 },
    { width: 30 },
    { width: 15, style: { numFmt: 'hh:mm' } },
    { width: 14 },
    { width: 24 },
    { width: 34 },
  ];

  addTable(
    detail,
    [
      'Arrival date', 'From', 'To', 'Ticket', 'Service', 'Name', 'Location',
      'Educational system', 'Status', 'Service duration',
      'Account type', 'Email / Username', 'Check-in time', 'Late arrival', 'File preparation status', 'Usher check-in notes',
    ],
    reservationRows,
    {
      alignments: [
        'center', 'center', 'center', 'center', 'left', 'left', 'left',
        'left', 'center', 'center',
        'left', 'left', 'center', 'center', 'center', 'left',
      ],
      colStyles: { 4: { bold: true, color: BRAND_COLOR }, 16: { color: MUTED_COLOR } },
    },
  );

  // Apply semantic status badge fills on column I (Status)
  records.forEach(({ ticket }, index) => {
    const style = STATUS_STYLES[ticket.status];
    if (!style) return;
    const cell = detail.getCell(index + 2, 9);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: style.fill } };
    cell.font = { name: FONT_NAME, size: 10.5, bold: true, color: { argb: style.font } };
  });

  detail.autoFilter = { from: 'A1', to: `P${detail.rowCount}` };
  return workbook.xlsx.writeBuffer();
}
