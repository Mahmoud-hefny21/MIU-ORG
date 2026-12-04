export const FONT_NAME = 'Calibri';
const BORDER_COLOR = 'FFE6D5D8';
const HEADER_FILL = 'FFA71D2D';
export const ZEBRA_FILL = 'FFFDF6F5';
const BLUSH_FILL = 'FFFBEFF0';
const INK_COLOR = 'FF1B2340';
export const MUTED_COLOR = 'FF4A5170';
export const BRAND_COLOR = 'FF8E1B2C';

export const cellBorder = {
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

export function excelDate(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? date : null;
}

export function addTable(sheet, columns, rows, { alignments = [], colStyles = {}, highlightRows = new Set() } = {}) {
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

export async function createReportWorkbook(title) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MIU Smart Queue';
  workbook.title = title;
  workbook.created = new Date();
  return workbook;
}

export function addStyledWorksheet(workbook, name) {
  return workbook.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 1, showGridLines: true }],
    properties: { tabColor: { argb: HEADER_FILL } },
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
}

export function addReportSheet(workbook, name, columns, rows = []) {
  const sheet = addStyledWorksheet(workbook, name);
  const fields = columns.map(column => typeof column === 'string' ? { label: column } : column);
  sheet.columns = fields.map(({ width = 22, format }) => ({ width, ...(format && { style: { numFmt: format } }) }));
  addTable(sheet, fields.map(column => column.label), rows, { alignments: fields.map(column => column.align) });
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, sheet.rowCount), column: columns.length } };
  return sheet;
}
