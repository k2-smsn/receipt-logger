// BUILD EMAIL
// Writes the weekly summary as a plain text email, covering the receipts logged since the previous summary. The
// subject gives the total per currency. The body has one block per currency with its category totals and largest
// charges, then the count of rows that could not be read.

const TIMEZONE = 'Asia/Manila';
const UNKNOWN_CURRENCY = 'no currency';
const MAX_VENDOR_LENGTH = 60;

const summary = $input.first().json;

return [{ json: { subject: buildSubject(summary), body: buildBody(summary) } }];

function buildSubject(data) {
  if (data.currencies.length === 0) return 'Weekly receipts: no receipts this week';
  return `Weekly receipts: ${data.currencies.map((group) => formatMoney(group.total, group.currency)).join(' + ')}`;
}

function buildBody(data) {
  return [
    `Receipts logged from ${data.windowStart} to ${data.windowEnd} (${TIMEZONE})`,
    '',
    ...(data.currencies.length === 0 ? ['No receipts were logged this week.', ''] : data.currencies.flatMap(describeCurrency)),
    `Rows with an unreadable date or amount: ${data.unreadableCount}`,
  ].join('\n');
}

function describeCurrency(group) {
  return [
    `${formatMoney(group.total, group.currency)} across ${group.receiptCount} ${group.receiptCount === 1 ? 'receipt' : 'receipts'}`,
    ...group.categories.map((entry) => `  ${entry.category.padEnd(14)}${formatAmount(entry.total).padStart(12)}`),
    'Largest charges:',
    ...group.topCharges.map((charge) => `  ${charge.date}  ${cleanVendor(charge.vendor)}  ${formatMoney(charge.amount, group.currency)}`),
    '',
  ];
}

function formatMoney(amount, currency) {
  return `${formatAmount(amount)} ${currency ?? `(${UNKNOWN_CURRENCY})`}`;
}

function formatAmount(amount) {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
}

// Vendor names come from email content, so control characters and the formula guard apostrophe are removed and
// the name is shortened before it goes into the email.
function cleanVendor(vendor) {
  const text = String(vendor).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/^'/, '').trim();
  return (text || 'unknown vendor').slice(0, MAX_VENDOR_LENGTH);
}
