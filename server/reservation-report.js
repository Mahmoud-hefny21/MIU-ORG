import { services } from './queue.js';

const statusLabels = {
  booked: 'Booked',
  checked_in: 'Checked in',
  called: 'Called',
  completed: 'Completed',
  replaced: 'Replaced',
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

function serviceDuration({ status, calledAt, finishedAt }) {
  if (status !== 'completed' || !Number.isFinite(calledAt) || !Number.isFinite(finishedAt) || finishedAt < calledAt) return null;
  return (finishedAt - calledAt) / 86_400_000;
}

function addTable(sheet, columns, rows) {
  const header = sheet.addRow(columns);
  header.height = 26;
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.alignment = { vertical: 'middle' };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFA71D2D' } };
  rows.forEach((values, index) => {
    const row = sheet.addRow(values);
    const lines = values.reduce((count, value, column) => typeof value === 'string'
      ? Math.max(count, Math.ceil(value.length / (sheet.getColumn(column + 1).width - 2))) : count, 1);
    row.height = 22 + (lines - 1) * 14;
    row.font = { color: { argb: 'FF1B2340' } };
    row.alignment = { vertical: 'middle', wrapText: true };
    if (index % 2 === 0) row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF4F8' } };
  });
}

export async function createReservationReport(tickets, reportDay, testMode = false) {
  // Use the same history rule as the customer ticket list.
  const records = tickets.map(ticket => ({ ticket, day: excelDate(ticket.day) }))
    .filter(({ ticket, day }) => ticket.status === 'completed' || ticket.status === 'replaced' || (day && ticket.day < reportDay))
    .sort((a, b) => (b.day?.getTime() ?? 0) - (a.day?.getTime() ?? 0) ||
      (a.ticket.start || '').localeCompare(b.ticket.start || '') ||
      (a.ticket.label || '').localeCompare(b.ticket.label || ''));
  const totals = { completed: 0, booked: 0, checked_in: 0, called: 0, replaced: 0 };
  const byService = new Map(Object.values(services).map(({ name }) => [name, 0]));
  const reservationRows = records.map(({ ticket, day }) => {
    const service = services[ticket.service]?.name || 'Unknown service';
    const knownStatus = Object.hasOwn(totals, ticket.status);
    if (knownStatus) totals[ticket.status]++;
    byService.set(service, (byService.get(service) || 0) + 1);
    return [day, excelTime(ticket.start), excelTime(ticket.end), ticket.label, service, ticket.name, ticket.room,
      ticket.education, knownStatus ? statusLabels[ticket.status] : ticket.status, serviceDuration(ticket)];
  });

  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MIU Smart Queue';
  workbook.title = 'Past reservations';

  const sheetOptions = { views: [{ state: 'frozen', ySplit: 1 }], properties: { tabColor: { argb: 'FFA71D2D' } } };
  const summary = workbook.addWorksheet('Summary', sheetOptions);
  summary.columns = [{ width: 32 }, { width: 20 }, { width: 70 }];
  addTable(summary, ['Metric', 'Value', 'Meaning'], [
    ['Report date', excelDate(reportDay), 'Date in Egypt when this report was generated'],
    ['Period start', records.findLast(record => record.day)?.day || '—', 'Earliest arrival date included'],
    ['Period end', records.find(record => record.day)?.day || '—', 'Latest arrival date included'],
    ['Past reservations', records.length, 'Reservations on earlier dates and any already marked completed'],
    ['Completed', totals.completed, 'Service was completed'],
    ['Called', totals.called, 'Called to the service desk, with no completion recorded'],
    ['Checked in', totals.checked_in, 'Arrival was verified, with no call recorded'],
    ['Booked', totals.booked, 'The reservation was made, with no check-in recorded'],
    ['Data source', testMode ? 'Local test' : 'Live', 'Reservation data for the active administrator session'],
    ['Service duration', 'Hours:minutes:seconds', 'Time from the ticket call until staff call the next ticket or complete the service. Blank if no duration was recorded.'],
  ]);
  for (const row of [2, 3, 4]) summary.getCell(row, 2).numFmt = 'yyyy-mm-dd';
  if (!records.length) summary.addRow(['No past reservations match the report.']);
  summary.addRow([]);
  addTable(summary, ['Service', 'Reservations', ''], [...byService]);

  const detail = workbook.addWorksheet('Reservations', sheetOptions);
  detail.columns = [
    { width: 16, style: { numFmt: 'yyyy-mm-dd' } }, { width: 14, style: { numFmt: 'hh:mm' } },
    { width: 14, style: { numFmt: 'hh:mm' } }, { width: 13 }, { width: 26 }, { width: 31 },
    { width: 24 }, { width: 27 }, { width: 19 }, { width: 21, style: { numFmt: '[h]:mm:ss' } },
  ];
  addTable(detail, ['Arrival date', 'From', 'To', 'Ticket', 'Service', 'Name', 'Location', 'Educational system', 'Status', 'Service duration'], reservationRows);
  detail.autoFilter = { from: 'A1', to: `J${detail.rowCount}` };
  return workbook.xlsx.writeBuffer();
}
