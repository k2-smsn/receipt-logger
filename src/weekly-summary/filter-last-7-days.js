// FILTER LAST 7 DAYS
// Keeps the sheet rows logged in the 7 days before this run. Rows are chosen by `Logged At`, the moment the workflow
// wrote them, and not by the purchase date. The summary runs every 7 days, so each receipt is counted in exactly one
// summary, including a receipt logged just after a summary or one whose purchase date is weeks old. A row added by
// hand without a readable `Logged At` is chosen by its purchase date instead, over the last 7 calendar days in
// Asia/Manila. Rows with a date or amount that cannot be read are counted, not kept. Blank rows are ignored.

const TIMEZONE = 'Asia/Manila';
const WINDOW_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const MAX_CATEGORY_LENGTH = 30;

const range = computeWindow(new Date(), TIMEZONE, WINDOW_DAYS);
const rows = readNonBlankRows($input.all());

return [{ json: selectWeek(rows, range) }];

function selectWeek(rows, range) {
  const readable = rows.filter(isReadableRow);
  return {
    windowStart: range.startDate,
    windowEnd: range.endDate,
    rows: readable.filter((row) => isInWindow(row, range)).map(toSummaryRow),
    unreadableCount: rows.length - readable.length,
  };
}

function readNonBlankRows(items) {
  return items.map((item) => item.json).filter((row) => !isBlankRow(row));
}

function computeWindow(now, timeZone, days) {
  const endDate = formatLocalDate(now, timeZone);
  return {
    startTime: now.getTime() - days * DAY_MS,
    endTime: now.getTime(),
    startDate: shiftDate(endDate, -(days - 1)),
    endDate,
  };
}

function formatLocalDate(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function shiftDate(isoDate, days) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

// `Read rows` outputs an empty item when the sheet has no data, which is not a receipt.
function isBlankRow(row) {
  return ['Date', 'Vendor', 'Amount'].every((key) => row[key] === undefined || row[key] === null || row[key] === '');
}

function isReadableRow(row) {
  return typeof row.Date === 'string' && DATE_PATTERN.test(row.Date.trim()) && Number.isFinite(readAmount(row.Amount));
}

function readAmount(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value.replace(/,/g, ''));
  return NaN;
}

// The window includes its end and excludes its start, so a row logged exactly at a run belongs to that run only.
function isInWindow(row, range) {
  const loggedAt = readLoggedAt(row['Logged At']);
  if (loggedAt !== null) return loggedAt > range.startTime && loggedAt <= range.endTime;
  const date = row.Date.trim();
  return date >= range.startDate && date <= range.endDate;
}

function readLoggedAt(value) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : time;
}

function toSummaryRow(row) {
  return {
    date: row.Date.trim(),
    vendor: String(row.Vendor ?? ''),
    amount: readAmount(row.Amount),
    currency: readCurrency(row.Currency),
    category: readCategory(row.Category),
  };
}

// Sheet cells can be edited by hand, so anything but a three-letter code counts as no currency.
function readCurrency(value) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return CURRENCY_PATTERN.test(code) ? code : null;
}

function readCategory(value) {
  const text = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().toLowerCase() : '';
  return text === '' ? 'other' : text.slice(0, MAX_CATEGORY_LENGTH);
}
