// NORMALIZE ROW
// Builds one sheet row per receipt. The keys match the sheet's header row exactly, because `Append to sheet` maps
// input fields to columns by name.

const TIMEZONE = 'Asia/Manila';
// A cell that starts with one of these characters is read as a formula by spreadsheet programs.
const FORMULA_START = /^[=+\-@\t\r]/;

const loggedAt = formatTimestamp(new Date(), TIMEZONE);

return $input.all().map((item) => ({ json: buildRow(item.json, loggedAt) }));

function buildRow(receipt, timestamp) {
  return {
    'Date': receipt.date,
    'Vendor': guardFormula(receipt.vendor),
    'Items': guardFormula(receipt.items ?? ''),
    'Amount': receipt.amount,
    'Currency': receipt.currency ?? '',
    'Category': receipt.category,
    'Gmail Message ID': receipt.messageId,
    'Logged At': timestamp,
  };
}

// Vendor and item text comes from email content anyone can send. The sheet is written in raw mode, so Google Sheets
// never evaluates it, and the apostrophe also protects a CSV export opened in a desktop spreadsheet program.
function guardFormula(text) {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

// Gives an ISO 8601 timestamp with the zone's offset, such as `2026-12-19T20:00:00+08:00`.
function formatTimestamp(date, timeZone) {
  const parts = readDateParts(date, timeZone);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${readOffset(date, timeZone)}`;
}

function readDateParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  return Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
}

function readOffset(date, timeZone) {
  const zoneName = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(date)
    .find((part) => part.type === 'timeZoneName').value;
  return zoneName === 'GMT' ? '+00:00' : zoneName.replace('GMT', '');
}
